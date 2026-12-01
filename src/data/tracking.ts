// 自造测试比赛跟踪数据：一场 10 分钟（600s）、10Hz、10 名球员 + 球的逐帧轨迹。
// 数据由确定性种子生成，可复现；其中内置 3 段编排回合，专门用于验证遮挡检测：
//   E1 (t≈100–132s, A 队攻 +Z 篮)：A33 韩擎在东端篮架立柱/背板前滞留，
//       CAM-03 篮后机位的视线被篮架立柱遮挡；
//   E2 (t≈300–338s, B 队攻 -Z 篮)：B55 石岩在西端篮架前滞留，CAM-04 对称场景；
//   E3 (t≈432–462s, B 队沿东侧底角)：B14 吴峥处于东侧看台前排观众带之后，
//       CAM-06 看台角落摇臂机位的视线被观众遮挡。
import { mulberry32 } from '../core/vec';
import type { BallTrack, PlayerTrack, TeamSide, TrackingData, Vec3 } from '../core/types';

export const TRACK_FPS = 10;
export const MATCH_DURATION_SEC = 600; // 十分钟
export const FRAME_COUNT = MATCH_DURATION_SEC * TRACK_FPS + 1; // 6001 帧（含 t=600）

export interface RosterEntry {
  id: string;
  jersey: number;
  name: string;
  team: TeamSide;
  role: string;
  /** 进攻坐标系锚点：x 为场地横向，az 为沿进攻方向距中线的距离（向己方攻击篮筐为正） */
  anchor: { x: number; az: number };
}

export const ROSTER: RosterEntry[] = [
  { id: 'A3', jersey: 3, name: '林骁', team: 'A', role: '控球后卫', anchor: { x: 0.6, az: 6.0 } },
  { id: 'A7', jersey: 7, name: '周屿', team: 'A', role: '得分后卫', anchor: { x: -5.4, az: 8.2 } },
  { id: 'A11', jersey: 11, name: '陈焰', team: 'A', role: '小前锋', anchor: { x: 5.6, az: 9.2 } },
  { id: 'A21', jersey: 21, name: '高垒', team: 'A', role: '大前锋', anchor: { x: -2.0, az: 10.8 } },
  { id: 'A33', jersey: 33, name: '韩擎', team: 'A', role: '中锋', anchor: { x: 1.7, az: 11.6 } },
  { id: 'B4', jersey: 4, name: '赵启', team: 'B', role: '控球后卫', anchor: { x: -0.6, az: 5.8 } },
  { id: 'B9', jersey: 9, name: '孙朗', team: 'B', role: '得分后卫', anchor: { x: 5.2, az: 8.4 } },
  { id: 'B14', jersey: 14, name: '吴峥', team: 'B', role: '小前锋', anchor: { x: 5.6, az: 9.6 } },
  { id: 'B22', jersey: 22, name: '郑凯', team: 'B', role: '大前锋', anchor: { x: 2.0, az: 10.8 } },
  { id: 'B55', jersey: 55, name: '石岩', team: 'B', role: '中锋', anchor: { x: -1.7, az: 11.6 } },
];

/** 回合时间表 [起, 止, 进攻方向 sign]（sign=+1 攻 +Z 篮，-1 攻 -Z 篮），覆盖 0–600s */
const POSSESSIONS: Array<[number, number, 1 | -1]> = [
  [0, 22, 1],
  [22, 45, -1],
  [45, 68, 1],
  [68, 90, -1],
  [90, 134, 1], // E1
  [134, 158, -1],
  [158, 182, 1],
  [182, 206, -1],
  [206, 230, 1],
  [230, 254, -1],
  [254, 278, 1],
  [278, 296, 1],
  [296, 340, -1], // E2
  [340, 364, 1],
  [364, 388, -1],
  [388, 412, 1],
  [412, 430, 1],
  [430, 466, -1], // E3
  [466, 490, 1],
  [490, 514, -1],
  [514, 538, 1],
  [538, 562, -1],
  [562, 600, 1],
];

interface EpisodeKey {
  t: number;
  x: number;
  z: number;
  y: number;
}

/** E1：A33 韩擎 东端篮架前滞留（CAM-03 被立柱遮挡） */
const EPISODE_E1_A33: EpisodeKey[] = [
  { t: 100, x: 3.2, z: 8.6, y: 0 },
  { t: 104, x: 1.2, z: 10.6, y: 0 },
  { t: 108, x: 0.4, z: 11.6, y: 0 },
  { t: 110, x: 0.15, z: 12.0, y: 0 },
  { t: 112.5, x: 0.05, z: 12.35, y: 0.1 },
  { t: 113.6, x: 0.0, z: 12.5, y: 0.55 },
  { t: 114.6, x: 0.05, z: 12.55, y: 0 },
  { t: 116.2, x: 0.0, z: 12.6, y: 0.5 },
  { t: 117.2, x: 0.05, z: 12.62, y: 0 },
  { t: 118, x: 0.05, z: 12.62, y: 0 },
  { t: 120, x: 0.02, z: 12.6, y: 0 },
  { t: 124, x: 0.05, z: 12.58, y: 0 },
  { t: 128, x: 0.1, z: 12.5, y: 0 },
  { t: 130, x: -0.6, z: 12.2, y: 0 },
  { t: 132, x: -2.2, z: 10.6, y: 0 },
];

/** E2：B55 石岩 西端篮架前滞留（CAM-04 对称场景） */
const EPISODE_E2_B55: EpisodeKey[] = [
  { t: 300, x: -3.0, z: -8.8, y: 0 },
  { t: 304, x: -1.1, z: -10.8, y: 0 },
  { t: 308, x: -0.4, z: -11.6, y: 0 },
  { t: 310, x: -0.15, z: -12.0, y: 0 },
  { t: 312.5, x: -0.05, z: -12.35, y: 0.1 },
  { t: 313.6, x: 0.0, z: -12.5, y: 0.55 },
  { t: 314.6, x: -0.05, z: -12.55, y: 0 },
  { t: 316.2, x: 0.0, z: -12.6, y: 0.5 },
  { t: 317.2, x: -0.05, z: -12.62, y: 0 },
  { t: 318, x: -0.05, z: -12.62, y: 0 },
  { t: 322, x: -0.02, z: -12.6, y: 0 },
  { t: 326, x: -0.05, z: -12.58, y: 0 },
  { t: 330, x: -0.1, z: -12.5, y: 0 },
  { t: 332, x: 0.6, z: -12.2, y: 0 },
  { t: 336, x: 2.2, z: -10.6, y: 0 },
];

/** E3：B14 吴峥 东侧底角，落入东侧看台前排观众视线（CAM-06） */
const EPISODE_E3_B14: EpisodeKey[] = [
  { t: 432, x: 5.8, z: -8.0, y: 0 },
  { t: 436, x: 6.4, z: -8.8, y: 0 },
  { t: 440, x: 6.9, z: -9.4, y: 0 },
  { t: 443, x: 7.05, z: -9.8, y: 0 },
  { t: 445, x: 7.0, z: -10.0, y: 0 },
  { t: 448, x: 7.05, z: -10.2, y: 0 },
  { t: 452, x: 6.95, z: -10.1, y: 0 },
  { t: 456, x: 7.0, z: -10.0, y: 0 },
  { t: 459, x: 6.8, z: -9.6, y: 0 },
  { t: 462, x: 6.2, z: -8.8, y: 0 },
];

const smooth = (u: number): number => u * u * (3 - 2 * u);

/** 用关键帧覆盖某球员轨迹的指定时间段（smoothstep 插值） */
function applyEpisode(track: PlayerTrack, keys: EpisodeKey[]): void {
  const f0 = Math.max(0, Math.round(keys[0].t * TRACK_FPS));
  const f1 = Math.min(FRAME_COUNT - 1, Math.round(keys[keys.length - 1].t * TRACK_FPS));
  for (let f = f0; f <= f1; f++) {
    const t = f / TRACK_FPS;
    let k = 0;
    while (k < keys.length - 2 && t > keys[k + 1].t) k++;
    const a = keys[k];
    const b = keys[k + 1];
    const u = smooth(Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))));
    track.xs[f] = a.x + (b.x - a.x) * u;
    track.zs[f] = a.z + (b.z - a.z) * u;
    track.ys[f] = a.y + (b.y - a.y) * u;
  }
}

function makePlayer(entry: RosterEntry, rng: () => number): PlayerTrack {
  const xs = new Float32Array(FRAME_COUNT);
  const zs = new Float32Array(FRAME_COUNT);
  const ys = new Float32Array(FRAME_COUNT);

  // 每个球员独立的运动相位，让抖动自然且互不相同
  const phase = rng() * Math.PI * 2;
  let curX = entry.anchor.x;
  let curZ = entry.anchor.az; // t=0 时 P0 进攻方向为 +1，世界 z = az

  for (const [t0, t1, sign] of POSSESSIONS) {
    const f0 = Math.round(t0 * TRACK_FPS);
    const f1 = Math.min(FRAME_COUNT - 1, Math.round(t1 * TRACK_FPS));
    const attackingTeam: TeamSide = sign === 1 ? 'A' : 'B';
    const isOffense = entry.team === attackingTeam;

    // 该回合的锚点（世界坐标）
    let ax: number;
    let az: number;
    if (isOffense) {
      ax = entry.anchor.x + (rng() - 0.5) * 0.8;
      az = entry.anchor.az + (rng() - 0.5) * 0.8;
    } else {
      // 防守站位：贴向被攻篮筐一侧 + 随机偏移
      ax = entry.anchor.x * 0.92 + (rng() - 0.5) * 1.4;
      az = entry.anchor.az + 1.0 + rng() * 1.2;
    }
    const targetX = ax;
    const targetZ = sign * az;

    // 回合内 2~4 个游走途经点
    const waypoints: Array<{ x: number; z: number }> = [];
    const wpCount = 2 + Math.floor(rng() * 3);
    for (let w = 0; w < wpCount; w++) {
      waypoints.push({
        x: ax + (rng() - 0.5) * 4.2,
        z: targetZ + (rng() - 0.5) * 4.2 * sign,
      });
    }
    waypoints.push({ x: targetX, z: targetZ });

    // 关键帧时间切分
    const segCount = waypoints.length;
    let prev = { x: curX, z: curZ };
    for (let s = 0; s < segCount; s++) {
      const wEnd = f0 + Math.round(((s + 1) / segCount) * (f1 - f0));
      const wStart = s === 0 ? f0 : f0 + Math.round((s / segCount) * (f1 - f0));
      const wp = waypoints[s];
      for (let f = wStart; f <= wEnd && f < FRAME_COUNT; f++) {
        const u = smooth((f - wStart) / Math.max(1, wEnd - wStart));
        const wobble = Math.sin(f * 0.35 + phase + s) * 0.06;
        xs[f] = prev.x + (wp.x - prev.x) * u + wobble;
        zs[f] = prev.z + (wp.z - prev.z) * u + Math.cos(f * 0.31 + phase) * 0.06;
        ys[f] = 0;
      }
      prev = wp;
    }
    curX = targetX;
    curZ = targetZ;
  }

  const track: PlayerTrack = {
    id: entry.id,
    jersey: entry.jersey,
    name: entry.name,
    team: entry.team,
    role: entry.role,
    xs,
    zs,
    ys,
  };
  return track;
}

/** 生成完整跟踪数据（幂等：每次调用结果一致，因为使用固定种子） */
export function generateTracking(): TrackingData {
  const rng = mulberry32(20261202);
  const players = ROSTER.map((e) => makePlayer(e, rng));
  const byId = new Map(players.map((p) => [p.id, p]));

  // 编排回合覆盖
  applyEpisode(byId.get('A33')!, EPISODE_E1_A33);
  applyEpisode(byId.get('B55')!, EPISODE_E2_B55);
  applyEpisode(byId.get('B14')!, EPISODE_E3_B14);

  // 球：默认跟随当前进攻方控球后卫，带运球起伏；三个编排回合跟随主角并含投篮弧线
  const ball: BallTrack = {
    xs: new Float32Array(FRAME_COUNT),
    ys: new Float32Array(FRAME_COUNT),
    zs: new Float32Array(FRAME_COUNT),
  };
  const carrierByTime = (t: number): PlayerTrack => {
    const pos = POSSESSIONS.find(([t0, t1]) => t >= t0 && t < t1) ?? POSSESSIONS[POSSESSIONS.length - 1];
    const attackingTeam: TeamSide = pos[2] === 1 ? 'A' : 'B';
    return byId.get(attackingTeam === 'A' ? 'A3' : 'B4')!;
  };

  for (let f = 0; f < FRAME_COUNT; f++) {
    const t = f / TRACK_FPS;
    const carrier = carrierByTime(t);
    const bob = 0.55 + 0.35 * Math.abs(Math.sin(f * 0.9)); // 运球高度
    ball.xs[f] = carrier.xs[f] + 0.18;
    ball.zs[f] = carrier.zs[f] + 0.22;
    ball.ys[f] = bob;
  }

  // E1 球：韩擎突破后上篮/补篮
  applyBallEpisode(ball, [
    { t: 108, x: 0.4, y: 1.1, z: 11.6 },
    { t: 112, x: 0.1, y: 1.2, z: 12.1 },
    { t: 113.6, x: 0.0, y: 3.15, z: 12.42 }, // 出手到篮圈
    { t: 114.4, x: 0.05, y: 2.6, z: 12.5 }, // 碰筐
    { t: 116.2, x: 0.0, y: 3.1, z: 12.42 }, // 补篮
    { t: 117.5, x: 0.1, y: 1.4, z: 12.7 },
    { t: 120, x: 0.2, y: 1.0, z: 12.8 },
    { t: 132, x: -2.0, y: 1.0, z: 10.8 },
  ]);
  // E2 球（镜像）
  applyBallEpisode(ball, [
    { t: 308, x: -0.4, y: 1.1, z: -11.6 },
    { t: 312, x: -0.1, y: 1.2, z: -12.1 },
    { t: 313.6, x: 0.0, y: 3.15, z: -12.42 },
    { t: 314.4, x: -0.05, y: 2.6, z: -12.5 },
    { t: 316.2, x: 0.0, y: 3.1, z: -12.42 },
    { t: 317.5, x: -0.1, y: 1.4, z: -12.7 },
    { t: 320, x: -0.2, y: 1.0, z: -12.8 },
    { t: 336, x: 2.0, y: 1.0, z: -10.8 },
  ]);
  // E3 球：吴峥底角接球三分
  applyBallEpisode(ball, [
    { t: 440, x: 6.9, y: 1.1, z: -9.4 },
    { t: 444, x: 7.05, y: 1.3, z: -9.9 },
    { t: 446.5, x: 6.7, y: 3.4, z: -8.6 }, // 三分出手弧线（飞向 +Z? 实际篮在 -Z 端，向 z=-12.4）
    { t: 448.5, x: 0.2, y: 3.05, z: -12.42 }, // 命中篮圈
    { t: 450, x: 0.4, y: 1.2, z: -12.8 },
    { t: 462, x: 6.2, y: 1.0, z: -8.8 },
  ]);

  return {
    matchId: 'MATCH-2026-CITY-R1-45016',
    matchName: '2026 城市篮球联赛 · 滨江体育馆站（红队 A vs 蓝队 B）',
    fps: TRACK_FPS,
    durationSec: MATCH_DURATION_SEC,
    frameCount: FRAME_COUNT,
    players,
    ball,
  };
}

function applyBallEpisode(ball: BallTrack, keys: Array<{ t: number; x: number; y: number; z: number }>): void {
  const f0 = Math.max(0, Math.round(keys[0].t * TRACK_FPS));
  const f1 = Math.min(FRAME_COUNT - 1, Math.round(keys[keys.length - 1].t * TRACK_FPS));
  for (let f = f0; f <= f1; f++) {
    const t = f / TRACK_FPS;
    let k = 0;
    while (k < keys.length - 2 && t > keys[k + 1].t) k++;
    const a = keys[k];
    const b = keys[k + 1];
    const u = smooth(Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))));
    ball.xs[f] = a.x + (b.x - a.x) * u;
    ball.ys[f] = a.y + (b.y - a.y) * u;
    ball.zs[f] = a.z + (b.z - a.z) * u;
  }
}

/** 取某帧某球员的脚底世界坐标 */
export function playerFootAt(track: PlayerTrack, frame: number): Vec3 {
  const f = Math.max(0, Math.min(track.xs.length - 1, frame));
  return { x: track.xs[f], y: track.ys[f], z: track.zs[f] };
}

export const frameAtTime = (t: number): number =>
  Math.max(0, Math.min(FRAME_COUNT - 1, Math.round(t * TRACK_FPS)));

/** 球员身体采样点（相对脚底的高度，米） */
export const BODY_SAMPLES = [
  { key: 'head' as const, label: '头部', height: 1.72 },
  { key: 'chest' as const, label: '躯干', height: 1.32 },
  { key: 'hip' as const, label: '腰胯', height: 0.92 },
  { key: 'knee' as const, label: '膝部', height: 0.5 },
  { key: 'feet' as const, label: '脚部', height: 0.08 },
];
