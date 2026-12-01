// 视锥 / 相机数学：由机位配置推导相机基向量与视场角，提供点在视锥内判定
import type { BodySpec, CameraRig, LensSpec, Vec3 } from './types';
import { clamp, cross, deg2rad, dot, normalize, sub } from './vec';

export const DEFAULT_ASPECT = 16 / 9;
export const DEFAULT_SENSOR_WIDTH_MM = 9.6; // 2/3 英寸 B4 成像器 16:9 宽度

export interface CameraBasis {
  pos: Vec3;
  target: Vec3;
  /** 视线方向（单位） */
  forward: Vec3;
  /** 相机右向量（单位） */
  right: Vec3;
  /** 相机上向量（单位） */
  up: Vec3;
  hfovDeg: number;
  vfovDeg: number;
  tanH: number;
  tanV: number;
  near: number;
  far: number;
  aspect: number;
  focalMm: number;
  sensorWidthMm: number;
}

/** 由焦距 + 成像器宽度 + 画幅比计算水平/垂直视场角 */
export function fovFromFocal(focalMm: number, sensorWidthMm: number, aspect: number) {
  const hfov = 2 * Math.atan(sensorWidthMm / (2 * focalMm));
  const tanH = Math.tan(hfov / 2);
  const vfov = 2 * Math.atan(tanH / aspect);
  return {
    hfovDeg: (hfov * 180) / Math.PI,
    vfovDeg: (vfov * 180) / Math.PI,
    tanH,
    tanV: Math.tan(vfov / 2),
  };
}

export function buildBasis(
  rig: CameraRig,
  aspect: number = DEFAULT_ASPECT,
  body?: BodySpec | null,
  lens?: LensSpec | null,
): CameraBasis {
  const sensorWidthMm = body?.sensorWidthMm ?? DEFAULT_SENSOR_WIDTH_MM;
  // 焦距钳制到镜头物理范围（数据异常时兜底）
  let focal = rig.focalMm;
  if (lens) focal = clamp(focal, lens.focalMinMm, lens.focalMaxMm);
  const fov = fovFromFocal(focal, sensorWidthMm, aspect);

  const forward = normalize(sub(rig.target, rig.position));
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  // 右手系约定：right = forward × worldUp（对称视锥下左右手系不影响覆盖集合）
  let right = cross(forward, worldUp);
  if (Math.hypot(right.x, right.y, right.z) < 1e-6) right = { x: 1, y: 0, z: 0 };
  right = normalize(right);
  const up = normalize(cross(right, forward));

  return {
    pos: rig.position,
    target: rig.target,
    forward,
    right,
    up,
    ...fov,
    near: 0.1,
    far: 120,
    aspect,
    focalMm: focal,
    sensorWidthMm,
  };
}

export interface FrustumClassify {
  inside: boolean;
  /** 沿视线深度（米） */
  depth: number;
  /** 相机空间 x / y（米） */
  camX: number;
  camY: number;
}

/** 判定世界点是否在视锥内（含近远裁剪面） */
export function classifyPoint(b: CameraBasis, p: Vec3): FrustumClassify {
  const d = sub(p, b.pos);
  const depth = dot(d, b.forward);
  const camX = dot(d, b.right);
  const camY = dot(d, b.up);
  const inside =
    depth >= b.near &&
    depth <= b.far &&
    Math.abs(camX) <= depth * b.tanH &&
    Math.abs(camY) <= depth * b.tanV;
  return { inside, depth, camX, camY };
}

/** 视锥 8 个角点（用于 3D 场景中画视锥线框），farDist 为绘制远端距离 */
export function frustumCorners(b: CameraBasis, farDist?: number): Vec3[] {
  const far = farDist ?? Math.min(b.far, 40);
  const near = b.near;
  const corner = (dist: number, sx: number, sy: number): Vec3 => ({
    x: b.pos.x + b.forward.x * dist + b.right.x * sx * dist * b.tanH + b.up.x * sy * dist * b.tanV,
    y: b.pos.y + b.forward.y * dist + b.right.y * sx * dist * b.tanH + b.up.y * sy * dist * b.tanV,
    z: b.pos.z + b.forward.z * dist + b.right.z * sx * dist * b.tanH + b.up.z * sy * dist * b.tanV,
  });
  const n = [
    corner(near, -1, -1),
    corner(near, 1, -1),
    corner(near, 1, 1),
    corner(near, -1, 1),
  ];
  const f = [
    corner(far, -1, -1),
    corner(far, 1, -1),
    corner(far, 1, 1),
    corner(far, -1, 1),
  ];
  return [...n, ...f]; // 0-3 near, 4-7 far
}

/** 视锥 12 条边的点对索引 */
export const FRUSTUM_EDGES: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 0], // near
  [4, 5], [5, 6], [6, 7], [7, 4], // far
  [0, 4], [1, 5], [2, 6], [3, 7], // connectors
];

/** 由 yaw/pitch（度）与距离生成目标点，供 UI 滑块使用 */
export function targetFromAngles(pos: Vec3, yawDeg: number, pitchDeg: number, dist = 12): Vec3 {
  const yaw = deg2rad(yawDeg);
  const pitch = deg2rad(pitchDeg);
  const cp = Math.cos(pitch);
  return {
    x: pos.x + Math.sin(yaw) * cp * dist,
    y: pos.y + Math.sin(pitch) * dist,
    z: pos.z + Math.cos(yaw) * cp * dist,
  };
}

/** 从 position/target 反推 yaw/pitch（度） */
export function anglesFromTarget(pos: Vec3, target: Vec3): { yawDeg: number; pitchDeg: number } {
  const d = sub(target, pos);
  const horiz = Math.hypot(d.x, d.z);
  return {
    yawDeg: (Math.atan2(d.x, d.z) * 180) / Math.PI,
    pitchDeg: (Math.atan2(d.y, horiz) * 180) / Math.PI,
  };
}
