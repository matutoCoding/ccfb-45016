// 浏览器内遮挡算法自检：在页面上直接运行关键几何/编排回合断言，
// 与 src/core/occlusion.test.ts 同源逻辑，供 Coverage 页"准确性自检"面板展示。
import { createEvaluator } from './analysis';
import { rayAABB, rayCylinderY, traceRay } from './occlusion';
import { getOccluders } from './venue';
import { DEFAULT_BODIES, DEFAULT_LENSES, DEFAULT_RIGS } from '../data/catalog';
import { frameAtTime, generateTracking } from '../data/tracking';
import type { Vec3 } from './types';

export interface SelfCheckItem {
  name: string;
  pass: boolean;
  detail: string;
}

export function runSelfCheck(): SelfCheckItem[] {
  const occ = getOccluders();
  const tracking = generateTracking();
  const items: SelfCheckItem[] = [];
  const add = (name: string, pass: boolean, detail: string) => items.push({ name, pass, detail });

  // 1. AABB 求交
  const board = occ.find((o) => o.id === 'BASKET-PLUS-BOARD');
  if (board && board.kind === 'aabb') {
    const t = rayAABB({ x: 0, y: 3.4, z: 10 }, { x: 0, y: 0, z: 1 }, board, 30);
    add('AABB 射线求交（背板命中）', t !== null && t > 2.6 && t < 3.0, `命中距离 t=${t?.toFixed(2) ?? 'null'}m（期望≈2.76）`);
  }

  // 2. 圆柱求交
  const pole = occ.find((o) => o.id === 'BASKET-PLUS-POLE');
  if (pole && pole.kind === 'cyl') {
    const o: Vec3 = { x: 0, y: 5.2, z: 17.3 };
    const aim: Vec3 = { x: 0, y: 2, z: 14.55 };
    const dx = aim.x - o.x;
    const dy = aim.y - o.y;
    const dz = aim.z - o.z;
    const l = Math.hypot(dx, dy, dz);
    const t = rayCylinderY(o, { x: dx / l, y: dy / l, z: dz / l }, pole, 10);
    add('圆柱射线求交（篮架立柱）', t !== null, `命中 t=${t?.toFixed(2) ?? 'null'}m`);
  }

  // 3. 三段编排回合关键帧
  const checkEpisode = (rigId: string, playerId: string, tSec: number, expectCode: number, expectBlockerPrefix: string, label: string) => {
    const rig = DEFAULT_RIGS.find((r) => r.id === rigId)!;
    const ev = createEvaluator(rig, DEFAULT_BODIES, DEFAULT_LENSES);
    const p = tracking.players.find((x) => x.id === playerId)!;
    const f = frameAtTime(tSec);
    const r = ev.evaluatePlayer({ x: p.xs[f], y: p.ys[f], z: p.zs[f] }, occ);
    const pass = r.code === expectCode && (r.blockerId ?? '').startsWith(expectBlockerPrefix);
    add(label, pass, `t=${tSec}s 判定 code=${r.code}（期望 ${expectCode}），遮挡体=${r.blockerId ?? '无'}，采样=${r.sample ?? '-'}`);
  };
  checkEpisode('RIG-CAM03', 'A33', 124, 2, 'BASKET-PLUS-POLE', 'E1 东端篮架立柱遮挡（CAM-03/A33@124s）');
  checkEpisode('RIG-CAM04', 'B55', 324, 2, 'BASKET-MINUS-POLE', 'E2 西端篮架立柱遮挡（CAM-04/B55@324s）');
  checkEpisode('RIG-CAM06', 'B14', 448, 3, 'STAND-E-R5-CROWD', 'E3 东侧看台观众遮挡（CAM-06/B14@448s）');

  // 4. 无遮挡对照：CAM-01 主机看中场球员
  const cam01 = DEFAULT_RIGS.find((r) => r.id === 'RIG-CAM01')!;
  const ev01 = createEvaluator(cam01, DEFAULT_BODIES, DEFAULT_LENSES);
  const a3 = tracking.players.find((p) => p.id === 'A3')!;
  const f0 = 10;
  const r01 = ev01.evaluatePlayer({ x: a3.xs[f0], y: a3.ys[f0], z: a3.zs[f0] }, occ);
  add('对照组：主机位中场球员无遮挡', r01.code === 1 || r01.code === 0, `t=10s A3 code=${r01.code}（1=可见/0=视锥外均属正常，2/3/4 为误报）`);

  // 5. traceRay 目标点之前不计遮挡
  const hit = traceRay({ x: 0, y: 1.7, z: 0 }, { x: 0, y: 1.7, z: 5 }, occ);
  add('射线仅统计相机与目标之间遮挡', hit === null, `中场空旷路径 hit=${hit?.occluder.id ?? '无'}`);

  return items;
}
