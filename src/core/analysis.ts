// 覆盖分析编排：覆盖网格 + 逐帧逐球员可见性时间线 + 遮挡事件提取。
// 纯计算模块，Web Worker 调用它完成全量分析；主线程也用它做单帧实时判定与自检。
import { BODY_SAMPLES } from '../data/tracking';
import { buildBasis, classifyPoint, DEFAULT_ASPECT, type CameraBasis } from './cameraMath';
import { traceRay } from './occlusion';
import { COURT } from './venue';
import type {
  AnalysisResult,
  BodySpec,
  CameraAnalysis,
  CameraRig,
  CameraTimeline,
  CoverageGrid,
  LensSpec,
  OcclusionEvent,
  Occluder,
  TrackingData,
  VisCode,
  Vec3,
} from './types';

export interface FramePlayerResult {
  code: VisCode;
  /** 触发判定的遮挡体在 occluders 数组中的 1-based 序号，0 表示无 */
  blockerIndex: number;
  blockerId?: string;
  category?: Occluder['category'];
  sample?: string;
}

/** 单个机位的分析器：视锥基向量只构建一次 */
export class CameraEvaluator {
  readonly basis: CameraBasis;
  readonly rigId: string;
  private readonly body?: BodySpec;
  private readonly lens?: LensSpec;

  constructor(rig: CameraRig, bodies: BodySpec[] = [], lenses: LensSpec[] = [], aspect = DEFAULT_ASPECT) {
    this.rigId = rig.id;
    this.body = bodies.find((b) => b.id === rig.bodyId);
    this.lens = lenses.find((l) => l.id === rig.lensId);
    this.basis = buildBasis(rig, aspect, this.body, this.lens);
  }

  /** 评估某一帧所有球员的可见性/遮挡状态 */
  evaluateFrame(tracking: TrackingData, frame: number, occluders: Occluder[]): FramePlayerResult[] {
    const f = Math.max(0, Math.min(tracking.frameCount - 1, frame));
    const out: FramePlayerResult[] = [];
    for (const p of tracking.players) {
      const footY = p.ys[f];
      const foot: Vec3 = { x: p.xs[f], y: footY, z: p.zs[f] };
      out.push(this.evaluatePlayer(foot, occluders));
    }
    return out;
  }

  /** 评估单个球员（脚底坐标 + 身体采样点） */
  evaluatePlayer(foot: Vec3, occluders: Occluder[]): FramePlayerResult {
    const samplePoint = (h: number): Vec3 => ({ x: foot.x, y: foot.y + h, z: foot.z });

    const head = samplePoint(BODY_SAMPLES[0].height);
    const chest = samplePoint(BODY_SAMPLES[1].height);
    const hip = samplePoint(BODY_SAMPLES[2].height);
    const knee = samplePoint(BODY_SAMPLES[3].height);
    const feet = samplePoint(BODY_SAMPLES[4].height);

    const headIn = classifyPoint(this.basis, head).inside;
    const chestIn = classifyPoint(this.basis, chest).inside;
    if (!headIn && !chestIn) {
      return { code: 0, blockerIndex: 0 };
    }

    // 上半身（头/躯干）射线 —— 决定是否为"被挡住"
    const upper = [
      { pt: head, sample: 'head' as const },
      { pt: chest, sample: 'chest' as const },
    ];
    let upperHit: { t: number; index: number; occ: Occluder; sample: string } | null = null;
    for (const s of upper) {
      const hit = traceRay(this.basis.pos, s.pt, occluders);
      if (hit) {
        const index = occluders.indexOf(hit.occluder) + 1;
        if (!upperHit || hit.t < upperHit.t) {
          upperHit = { t: hit.t, index, occ: hit.occluder, sample: s.sample };
        }
      }
    }
    if (upperHit) {
      const isBasket = upperHit.occ.category === 'basket';
      return {
        code: isBasket ? 2 : 3,
        blockerIndex: upperHit.index,
        blockerId: upperHit.occ.id,
        category: upperHit.occ.category,
        sample: upperHit.sample,
      };
    }

    // 下肢采样：仅部分遮挡
    for (const s of [
      { pt: hip, sample: 'hip' as const },
      { pt: knee, sample: 'knee' as const },
      { pt: feet, sample: 'feet' as const },
    ]) {
      const hit = traceRay(this.basis.pos, s.pt, occluders);
      if (hit) {
        return {
          code: 4,
          blockerIndex: occluders.indexOf(hit.occluder) + 1,
          blockerId: hit.occluder.id,
          category: hit.occluder.category,
          sample: s.sample,
        };
      }
    }
    return { code: 1, blockerIndex: 0 };
  }

  /** 覆盖网格：在球场矩形内按 step 采样地面点，分类 视锥外/可见/遮挡 */
  buildGrid(occluders: Occluder[], step: number): CoverageGrid {
    const minX = COURT.minX;
    const maxX = COURT.maxX;
    const minZ = COURT.minZ;
    const maxZ = COURT.maxZ;
    const nx = Math.max(1, Math.round((maxX - minX) / step));
    const nz = Math.max(1, Math.round((maxZ - minZ) / step));
    const dx = (maxX - minX) / nx;
    const dz = (maxZ - minZ) / nz;
    const status = new Uint8Array(nx * nz);
    const blocker = new Int32Array(nx * nz);
    let visible = 0;
    let occluded = 0;
    let inside = 0;

    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const i = iz * nx + ix;
        const p: Vec3 = { x: minX + (ix + 0.5) * dx, y: 0.05, z: minZ + (iz + 0.5) * dz };
        const cls = classifyPoint(this.basis, p);
        if (!cls.inside) {
          status[i] = 0;
          continue;
        }
        inside++;
        const hit = traceRay(this.basis.pos, p, occluders);
        if (hit) {
          status[i] = 2;
          blocker[i] = occluders.indexOf(hit.occluder) + 1;
          occluded++;
        } else {
          status[i] = 1;
          visible++;
        }
      }
    }

    return {
      cameraId: this.rigId,
      minX,
      maxX,
      minZ,
      maxZ,
      step: dx,
      nx,
      nz,
      status,
      blocker,
      visibleCells: visible,
      occludedCells: occluded,
      insideCells: inside,
      coveragePct: visible / (nx * nz),
    };
  }
}

/** 构造机位分析器 */
export function createEvaluator(rig: CameraRig, bodies: BodySpec[], lenses: LensSpec[]): CameraEvaluator {
  return new CameraEvaluator(rig, bodies, lenses);
}

/** 提取遮挡事件：把同一球员连续的上半身遮挡帧合并为事件（允许 ≤2 帧间断） */
export function extractEvents(
  rig: CameraRig,
  tracking: TrackingData,
  timeline: CameraTimeline,
  occluders: Occluder[],
): OcclusionEvent[] {
  const P = tracking.players.length;
  const N = tracking.frameCount;
  const events: OcclusionEvent[] = [];

  for (let p = 0; p < P; p++) {
    const player = tracking.players[p];
    // 收集该球员所有"上半身被挡"帧（code 2 篮架 / code 3 其他）
    const blockedFrames: number[] = [];
    for (let f = 0; f < N; f++) {
      const code = timeline.vis[f * P + p];
      if (code === 2 || code === 3) blockedFrames.push(f);
    }
    if (blockedFrames.length === 0) continue;

    // 按 ≤2 帧间隙分段
    const runs: Array<{ start: number; end: number; frames: number[] }> = [];
    let runStart = blockedFrames[0];
    let prev = blockedFrames[0];
    let runFrames = [blockedFrames[0]];
    for (let i = 1; i < blockedFrames.length; i++) {
      const f = blockedFrames[i];
      if (f - prev <= 3) {
        // 连续或小间隙（10Hz 下 ≤0.3s）
        runFrames.push(f);
        prev = f;
      } else {
        runs.push({ start: runStart, end: prev, frames: runFrames });
        runStart = f;
        prev = f;
        runFrames = [f];
      }
    }
    runs.push({ start: runStart, end: prev, frames: runFrames });

    for (const run of runs) {
      // 取该段内出现次数最多的遮挡体
      const vote = new Map<number, number>();
      for (const f of run.frames) {
        const bi = timeline.blocker[f * P + p];
        if (bi > 0) vote.set(bi, (vote.get(bi) ?? 0) + 1);
      }
      let bestIndex = 0;
      let bestCount = 0;
      vote.forEach((cnt, idx) => {
        if (cnt > bestCount) {
          bestCount = cnt;
          bestIndex = idx;
        }
      });
      const occ = bestIndex > 0 ? occluders[bestIndex - 1] : undefined;
      const startT = run.start / tracking.fps;
      const endT = run.end / tracking.fps;
      events.push({
        id: `${rig.id}-${player.id}-${run.start}`,
        cameraId: rig.id,
        cameraCode: rig.code,
        playerId: player.id,
        playerName: player.name,
        jersey: player.jersey,
        team: player.team,
        startFrame: run.start,
        endFrame: run.end,
        startT,
        endT,
        durationSec: Math.max(0.1, endT - startT),
        occluderId: occ?.id ?? 'UNKNOWN',
        occluderLabel: occ?.label ?? '未知遮挡体',
        category: occ?.category ?? 'structure',
        sample: 'chest',
      });
    }
  }
  // 按开始时间排序
  events.sort((a, b) => a.startFrame - b.startFrame || a.cameraCode.localeCompare(b.cameraCode));
  return events;
}

export interface AnalyzeProgress {
  stage: string;
  pct: number;
}

/** 分析单个机位 */
export function analyzeCamera(
  rig: CameraRig,
  tracking: TrackingData,
  occluders: Occluder[],
  gridStep: number,
  bodies: BodySpec[],
  lenses: LensSpec[],
): CameraAnalysis {
  const evaluator = createEvaluator(rig, bodies, lenses);
  const grid = evaluator.buildGrid(occluders, gridStep);

  const P = tracking.players.length;
  const N = tracking.frameCount;
  const vis = new Uint8Array(N * P);
  const blocker = new Int16Array(N * P);
  let visibleFrames = 0;
  let basketBlockFrames = 0;

  for (let f = 0; f < N; f++) {
    const results = evaluator.evaluateFrame(tracking, f, occluders);
    for (let p = 0; p < P; p++) {
      const r = results[p];
      vis[f * P + p] = r.code;
      blocker[f * P + p] = r.blockerIndex <= 32767 ? r.blockerIndex : 0;
      if (r.code === 1) visibleFrames++;
      if (r.code === 2) basketBlockFrames++;
    }
  }

  const timeline: CameraTimeline = { cameraId: rig.id, vis, blocker };
  const events = extractEvents(rig, tracking, timeline, occluders);
  const basketEvents = events.filter((e) => e.category === 'basket');

  return {
    cameraId: rig.id,
    cameraCode: rig.code,
    grid,
    timeline,
    events,
    stats: {
      coveragePct: grid.coveragePct,
      basketBlockEvents: basketEvents.length,
      otherBlockEvents: events.length - basketEvents.length,
      playerVisiblePct: visibleFrames / (N * P),
      basketBlockFrames,
    },
  };
}

/** 分析全部机位（Worker 入口；onProgress 可选回调） */
export function analyzeAll(
  rigs: CameraRig[],
  tracking: TrackingData,
  occluders: Occluder[],
  gridStep: number,
  bodies: BodySpec[],
  lenses: LensSpec[],
  onProgress?: (p: AnalyzeProgress) => void,
): AnalysisResult {
  const t0 = performance.now();
  const cameras: CameraAnalysis[] = [];
  const total = rigs.length || 1;
  for (let i = 0; i < rigs.length; i++) {
    const rig = rigs[i];
    onProgress?.({ stage: `正在计算 ${rig.code} 覆盖网格与逐帧遮挡`, pct: Math.round((i / total) * 96) });
    cameras.push(analyzeCamera(rig, tracking, occluders, gridStep, bodies, lenses));
    onProgress?.({ stage: `${rig.code} 完成`, pct: Math.round(((i + 1) / total) * 96) });
  }
  const allEvents = cameras.flatMap((c) => c.events);
  const result: AnalysisResult = {
    createdAt: Date.now(),
    durationMs: Math.round(performance.now() - t0),
    gridStep,
    occluders,
    cameras,
    totalBasketEvents: allEvents.filter((e) => e.category === 'basket').length,
    totalEvents: allEvents.length,
  };
  onProgress?.({ stage: '分析完成', pct: 100 });
  return result;
}

/** 取某机位某帧某球员的可见性（主线程实时徽章用） */
export function liveFrameStatus(
  rig: CameraRig,
  tracking: TrackingData,
  frame: number,
  occluders: Occluder[],
  bodies: BodySpec[],
  lenses: LensSpec[],
): FramePlayerResult[] {
  return createEvaluator(rig, bodies, lenses).evaluateFrame(tracking, frame, occluders);
}
