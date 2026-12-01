// 射线 vs 遮挡体求交 —— 遮挡判定的几何核心
// 所有函数纯函数、无副作用，主线程 / Web Worker / 单元测试共用同一份实现。
import type { AabbOccluder, CylOccluder, Occluder, Vec3 } from './types';
import { sub } from './vec';

export interface RayHit {
  /** 沿射线方向的参数 t（距离，米） */
  t: number;
  occluder: Occluder;
  point: Vec3;
}

const EPS = 1e-4;

/**
 * 射线（原点 o，单位方向 d）与轴对齐包围盒求交（slab 法）。
 * 返回最近的正 t；若原点在盒内则返回 null（视为该遮挡体不阻挡本机位）。
 * maxT：只考虑 t <= maxT 的命中。
 */
export function rayAABB(o: Vec3, d: Vec3, box: AabbOccluder, maxT: number): number | null {
  let tmin = -Infinity;
  let tmax = Infinity;

  const axes: Array<[number, number, number, number]> = [
    [o.x, d.x, box.min.x, box.max.x],
    [o.y, d.y, box.min.y, box.max.y],
    [o.z, d.z, box.min.z, box.max.z],
  ];

  for (const [oo, dd, lo, hi] of axes) {
    if (Math.abs(dd) < 1e-12) {
      if (oo < lo - EPS || oo > hi + EPS) return null; // 射线平行且在板外
    } else {
      let t1 = (lo - oo) / dd;
      let t2 = (hi - oo) / dd;
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }

  // 原点位于盒内（tmin<0<tmax）：相机自身处在该遮挡体中，不计遮挡
  if (tmin < -EPS && tmax > EPS) return null;
  const t = tmin >= 0 ? tmin : tmax;
  if (t < EPS || t > maxT + EPS) return null;
  return Math.min(t, maxT);
}

/**
 * 射线与竖直圆柱（轴沿 Y，圆心 (cx,cz)，半径 r，高度 [y0,y1]）求交。
 * 先解 XZ 平面二次方程，再校验交点高度区间。
 */
export function rayCylinderY(o: Vec3, d: Vec3, c: CylOccluder, maxT: number): number | null {
  const ox = o.x - c.cx;
  const oz = o.z - c.cz;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-12) {
    // 射线竖直：若水平位置在圆内则整条线在柱内
    if (ox * ox + oz * oz <= c.radius * c.radius) {
      const t0 = (c.y0 - o.y) / d.y;
      const t1 = (c.y1 - o.y) / d.y;
      const lo = Math.min(t0, t1);
      const hi = Math.max(t0, t1);
      if (hi >= 0 && lo <= maxT) return Math.max(0, lo) <= EPS ? null : Math.max(0, lo);
    }
    return null;
  }
  const b = 2 * (ox * d.x + oz * d.z);
  const cc = ox * ox + oz * oz - c.radius * c.radius;
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const roots = [(-b - sq) / (2 * a), (-b + sq) / (2 * a)];
  for (const t of roots) {
    if (t < EPS || t > maxT + EPS) continue;
    const y = o.y + d.y * t;
    if (y >= c.y0 - EPS && y <= c.y1 + EPS) return Math.min(t, maxT);
  }
  return null;
}

/**
 * 从 origin 向 target 发射射线，返回路径上最近的遮挡命中。
 * 只统计严格位于相机与目标之间的遮挡体（t < 目标距离）。
 */
export function traceRay(origin: Vec3, target: Vec3, occluders: Occluder[]): RayHit | null {
  const delta = sub(target, origin);
  const dist = Math.hypot(delta.x, delta.y, delta.z);
  if (dist < 1e-6) return null;
  const d: Vec3 = { x: delta.x / dist, y: delta.y / dist, z: delta.z / dist };
  const maxT = dist - 1e-3; // 目标点自身不算遮挡

  let best: RayHit | null = null;
  for (const occ of occluders) {
    const t = occ.kind === 'aabb' ? rayAABB(origin, d, occ, maxT) : rayCylinderY(origin, d, occ, maxT);
    if (t !== null && (best === null || t < best.t)) {
      best = {
        t,
        occluder: occ,
        point: { x: origin.x + d.x * t, y: origin.y + d.y * t, z: origin.z + d.z * t },
      };
    }
  }
  return best;
}

/** 批量：某条射线是否被任意遮挡体挡住（可指定类别过滤） */
export function isBlocked(
  origin: Vec3,
  target: Vec3,
  occluders: Occluder[],
  categories?: Occluder['category'][],
): RayHit | null {
  const list = categories ? occluders.filter((o) => categories.includes(o.category)) : occluders;
  return traceRay(origin, target, list);
}
