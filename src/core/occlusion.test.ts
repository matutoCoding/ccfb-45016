// 遮挡计算准确性验证：几何原语 + 三段编排回合的端到端断言
import { describe, expect, it } from 'vitest';
import { analyzeAll, analyzeCamera, createEvaluator } from './analysis';
import { buildBasis, classifyPoint } from './cameraMath';
import { rayAABB, rayCylinderY, traceRay } from './occlusion';
import { getOccluders } from './venue';
import { DEFAULT_BODIES, DEFAULT_LENSES, DEFAULT_RIGS } from '../data/catalog';
import { frameAtTime, generateTracking } from '../data/tracking';
import type { Vec3 } from './types';

const occ = getOccluders();
const tracking = generateTracking();
const rigById = new Map(DEFAULT_RIGS.map((r) => [r.id, r]));

describe('射线求交原语', () => {
  it('rayAABB slab 法命中盒体正面', () => {
    const box = occ.find((o) => o.id === 'BASKET-PLUS-BOARD')!;
    if (box.kind !== 'aabb') throw new Error('wrong kind');
    const o: Vec3 = { x: 0, y: 3.4, z: 10 };
    const d: Vec3 = { x: 0, y: 0, z: 1 };
    const t = rayAABB(o, d, box, 30);
    // 背板 z min ≈ 12.76 → t ≈ 2.76
    expect(t).not.toBeNull();
    expect(t!).toBeGreaterThan(2.6);
    expect(t!).toBeLessThan(3.0);
  });

  it('rayAABB 平行且在盒外返回 null', () => {
    const box = occ.find((o) => o.id === 'BASKET-PLUS-BOARD')!;
    if (box.kind !== 'aabb') throw new Error('wrong kind');
    const o: Vec3 = { x: 5, y: 3.4, z: 10 };
    const d: Vec3 = { x: 0, y: 0, z: 1 };
    expect(rayAABB(o, d, box, 30)).toBeNull();
  });

  it('rayCylinderY 命中篮架立柱', () => {
    const pole = occ.find((o) => o.id === 'BASKET-PLUS-POLE')!;
    if (pole.kind !== 'cyl') throw new Error('wrong kind');
    const origin: Vec3 = { x: 0, y: 5.2, z: 17.3 };
    const aim: Vec3 = { x: 0, y: 2.0, z: 14.55 };
    const dx = aim.x - origin.x;
    const dy = aim.y - origin.y;
    const dz = aim.z - origin.z;
    const l = Math.hypot(dx, dy, dz);
    const d: Vec3 = { x: dx / l, y: dy / l, z: dz / l };
    const hit = rayCylinderY(origin, d, pole, 10);
    expect(hit).not.toBeNull();
  });

  it('traceRay 目标点之前的遮挡才计数', () => {
    const origin: Vec3 = { x: 0, y: 1.7, z: 0 };
    const target: Vec3 = { x: 0, y: 1.7, z: 5 };
    // 路径上没有遮挡体（中场）
    expect(traceRay(origin, target, occ)).toBeNull();
  });

  it('视锥判定：CAM-01 主机能看到中场', () => {
    const rig = rigById.get('RIG-CAM01')!;
    const basis = buildBasis(rig, 16 / 9, DEFAULT_BODIES[0], DEFAULT_LENSES.find((l) => l.id === rig.lensId));
    expect(classifyPoint(basis, { x: 0, y: 1, z: 0 }).inside).toBe(true);
  });
});

describe('编排回合 E1：A33 被东端篮架立柱遮挡（CAM-03）', () => {
  const rig = rigById.get('RIG-CAM03')!;
  const evaluator = createEvaluator(rig, DEFAULT_BODIES, DEFAULT_LENSES);
  const player = tracking.players.find((p) => p.id === 'A33')!;

  it('t=124s 滞留帧头部/躯干射线被 BASKET-PLUS-POLE 遮挡，判定 code=2', () => {
    const r = evaluator.evaluatePlayer(
      { x: player.xs[frameAtTime(124)], y: player.ys[frameAtTime(124)], z: player.zs[frameAtTime(124)] },
      occ,
    );
    console.log('[E1 t=124]', r, 'player=', {
      x: player.xs[frameAtTime(124)].toFixed(2),
      z: player.zs[frameAtTime(124)].toFixed(2),
    });
    expect(r.code).toBe(2);
    expect(r.blockerId).toBe('BASKET-PLUS-POLE');
  });

  it('118–128s 窗口内存在连续篮架遮挡帧', () => {
    let blocked = 0;
    for (let t = 118; t <= 128; t += 0.5) {
      const f = frameAtTime(t);
      const r = evaluator.evaluatePlayer({ x: player.xs[f], y: player.ys[f], z: player.zs[f] }, occ);
      if (r.code === 2) blocked++;
    }
    console.log('[E1 window] blocked samples:', blocked, '/ 21');
    expect(blocked).toBeGreaterThanOrEqual(10);
  });

  it('事件提取生成 CAM-03/A33 在 E1 窗口(108–132s)内的篮架遮挡事件', () => {
    const analysis = analyzeCameraOne(rig);
    const inWindow = analysis.events.filter(
      (e) => e.playerId === 'A33' && e.category === 'basket' && e.startT >= 108 && e.endT <= 133,
    );
    console.log('[E1 events in window]', inWindow.map((e) => ({ t: [e.startT, e.endT], dur: e.durationSec, by: e.occluderId })));
    expect(inWindow.length).toBeGreaterThanOrEqual(1);
    const ev = inWindow[0];
    expect(ev.cameraCode).toBe('CAM-03');
    expect(ev.durationSec).toBeGreaterThan(3);
    expect(ev.occluderId).toBe('BASKET-PLUS-POLE');
  });
});

describe('编排回合 E2：B55 被西端篮架遮挡（CAM-04，对称）', () => {
  const rig = rigById.get('RIG-CAM04')!;
  const evaluator = createEvaluator(rig, DEFAULT_BODIES, DEFAULT_LENSES);
  const player = tracking.players.find((p) => p.id === 'B55')!;

  it('t=324s 判定 code=2 且遮挡体为 BASKET-MINUS-POLE', () => {
    const f = frameAtTime(324);
    const r = evaluator.evaluatePlayer({ x: player.xs[f], y: player.ys[f], z: player.zs[f] }, occ);
    console.log('[E2 t=324]', r);
    expect(r.code).toBe(2);
    expect(r.blockerId).toBe('BASKET-MINUS-POLE');
  });

  it('事件提取生成 CAM-04/B55 在 E2 窗口(296–340s)内的长时篮架遮挡事件（立柱）', () => {
    const analysis = analyzeCameraOne(rig);
    const inWindow = analysis.events.filter(
      (e) => e.playerId === 'B55' && e.category === 'basket' && e.startT >= 296 && e.endT <= 341 && e.durationSec >= 5,
    );
    console.log('[E2 events in window]', inWindow.map((e) => ({ t: [e.startT, e.endT], dur: e.durationSec, by: e.occluderId })));
    expect(inWindow.length).toBeGreaterThanOrEqual(1);
    expect(inWindow[0].occluderId).toBe('BASKET-MINUS-POLE');
    expect(inWindow[0].durationSec).toBeGreaterThan(15);
  });
});

describe('编排回合 E3：B14 被东侧看台观众遮挡（CAM-06）', () => {
  const rig = rigById.get('RIG-CAM06')!;
  const evaluator = createEvaluator(rig, DEFAULT_BODIES, DEFAULT_LENSES);
  const player = tracking.players.find((p) => p.id === 'B14')!;

  it('t=448s 判定为看台/观众遮挡（code=3, category=stand）', () => {
    const f = frameAtTime(448);
    const r = evaluator.evaluatePlayer({ x: player.xs[f], y: player.ys[f], z: player.zs[f] }, occ);
    console.log('[E3 t=448]', r, 'player=', {
      x: player.xs[f].toFixed(2),
      z: player.zs[f].toFixed(2),
    });
    expect([2, 3, 4]).toContain(r.code);
    expect(r.category).toBe('stand');
  });

  it('事件列表包含 CAM-06/B14 在 E3 窗口(430–470s)内的看台观众遮挡事件', () => {
    const analysis = analyzeCameraOne(rig);
    const inWindow = analysis.events.filter(
      (e) => e.playerId === 'B14' && e.category === 'stand' && e.startT >= 430 && e.endT <= 471 && e.durationSec >= 10,
    );
    console.log('[E3 events in window]', inWindow.map((e) => ({ t: [e.startT, e.endT], dur: e.durationSec, by: e.occluderId })));
    expect(inWindow.length).toBeGreaterThanOrEqual(1);
    const ev = inWindow[0];
    expect(ev.cameraCode).toBe('CAM-06');
    expect(ev.occluderId).toBe('STAND-E-R5-CROWD-1');
  });
});

describe('全量分析（六机位 × 6001 帧 × 10 球员）', () => {
  it('analyzeAll 完成且三段回合事件齐全，覆盖网格合理', () => {
    const result = analyzeAll(DEFAULT_RIGS, tracking, occ, 0.5, DEFAULT_BODIES, DEFAULT_LENSES);
    console.log('[analyzeAll] durationMs=', result.durationMs, 'basketEvents=', result.totalBasketEvents, 'allEvents=', result.totalEvents);
    for (const c of result.cameras) {
      console.log(
        `  ${c.cameraCode} cov=${(c.stats.coveragePct * 100).toFixed(1)}% basketEv=${c.stats.basketBlockEvents} otherEv=${c.stats.otherBlockEvents} visible=${(c.stats.playerVisiblePct * 100).toFixed(1)}% grid=${c.grid.nx}x${c.grid.nz}`,
      );
    }
    const byCamPlayer = new Set(result.cameras.flatMap((c) => c.events.map((e) => `${e.cameraId}:${e.playerId}:${e.category}`)));
    expect(byCamPlayer.has('RIG-CAM03:A33:basket')).toBe(true);
    expect(byCamPlayer.has('RIG-CAM04:B55:basket')).toBe(true);
    expect(byCamPlayer.has('RIG-CAM06:B14:stand')).toBe(true);
    expect(result.totalBasketEvents).toBeGreaterThanOrEqual(2);
  });
});

// 单机位分析辅助（与 Worker 路径一致）
function analyzeCameraOne(rig: (typeof DEFAULT_RIGS)[number]) {
  return analyzeCamera(rig, tracking, occ, 0.5, DEFAULT_BODIES, DEFAULT_LENSES);
}
