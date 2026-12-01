// 程序化 Canvas 纹理：球场地板标线、观众席、LED 广告、大屏、球员/机位标签
// 全部离线生成，不依赖任何外部图片资源。
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { Scene } from '@babylonjs/core/scene';
import { COURT } from '../core/venue';
import type { LightingState } from '../core/types';

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** 球场地板纹理（含 FIBA 风格标线）。画布坐标与世界坐标按 60px/m 等比映射 */
export function drawCourtCanvas(): HTMLCanvasElement {
  const PPM = 60; // pixels per meter
  const W = Math.round((COURT.maxX - COURT.minX) * PPM); // 900
  const H = Math.round((COURT.maxZ - COURT.minZ) * PPM); // 1680
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d')!;
  const px = (x: number) => (x - COURT.minX) * PPM;
  const pz = (z: number) => (z - COURT.minZ) * PPM;

  // 木地板底色 + 板条
  ctx.fillStyle = '#b98a52';
  ctx.fillRect(0, 0, W, H);
  for (let x = COURT.minX; x < COURT.maxX; x += 0.22) {
    const shade = 0.92 + ((Math.sin(x * 12.9898) * 43758.5453) % 1) * 0.12;
    ctx.fillStyle = `rgb(${Math.round(190 * shade)},${Math.round(140 * shade)},${Math.round(86 * shade)})`;
    ctx.fillRect(px(x), 0, 0.22 * PPM + 1, H);
    ctx.strokeStyle = 'rgba(90,60,30,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px(x), 0);
    ctx.lineTo(px(x), H);
    ctx.stroke();
    // 板条错缝
    for (let z = -14 + ((x * 7) % 2); z < 14; z += 2.4) {
      ctx.beginPath();
      ctx.moveTo(px(x), pz(z));
      ctx.lineTo(px(x + 0.22), pz(z));
      ctx.stroke();
    }
  }
  // 地板反光渐变（中部略亮）
  const gloss = ctx.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, H * 0.62);
  gloss.addColorStop(0, 'rgba(255,240,210,0.18)');
  gloss.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = gloss;
  ctx.fillRect(0, 0, W, H);

  const line = (width = 5, color = 'rgba(255,255,255,0.95)') => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
  };
  const rectWorld = (x0: number, z0: number, x1: number, z1: number) =>
    ctx.strokeRect(px(Math.min(x0, x1)), pz(Math.min(z0, z1)), Math.abs(x1 - x0) * PPM, Math.abs(z1 - z0) * PPM);

  // 禁区着色（两端）
  for (const sign of [1, -1] as const) {
    const zBase = 14 * sign;
    const zFt = COURT.freeThrowZPlus * sign;
    ctx.fillStyle = sign === 1 ? 'rgba(79,157,255,0.20)' : 'rgba(255,93,93,0.18)';
    ctx.fillRect(
      px(-COURT.laneHalfWidth),
      Math.min(pz(zBase), pz(zFt)),
      COURT.laneHalfWidth * 2 * PPM,
      Math.abs(zBase - zFt) * PPM,
    );
  }

  // 边界
  line(7);
  rectWorld(COURT.minX, COURT.minZ, COURT.maxX, COURT.maxZ);
  // 中线
  line(5);
  ctx.beginPath();
  ctx.moveTo(px(COURT.minX), pz(0));
  ctx.lineTo(px(COURT.maxX), pz(0));
  ctx.stroke();
  // 中圈
  ctx.beginPath();
  ctx.arc(px(0), pz(0), COURT.centerCircleRadius * PPM, 0, Math.PI * 2);
  ctx.stroke();
  // 中圈logo
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('滨江体育馆', px(0), pz(0) - 14);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('BINJIANG ARENA', px(0), pz(0) + 30);

  // 两端标线
  for (const sign of [1, -1] as const) {
    const zBase = 14 * sign;
    const zFt = COURT.freeThrowZPlus * sign;
    const zRim = COURT.rimZPlus * sign;
    // 禁区矩形
    line(5);
    rectWorld(-COURT.laneHalfWidth, zBase, COURT.laneHalfWidth, zFt);
    // 罚球圈（朝场内半圆 + 虚线另一半）
    const ftCx = px(0);
    const ftCy = pz(zFt);
    ctx.beginPath();
    if (sign === 1) ctx.arc(ftCx, ftCy, 1.8 * PPM, Math.PI, Math.PI * 2); // 朝 -z（画布上方）
    else ctx.arc(ftCx, ftCy, 1.8 * PPM, 0, Math.PI);
    ctx.stroke();
    ctx.setLineDash([10, 10]);
    ctx.beginPath();
    if (sign === 1) ctx.arc(ftCx, ftCy, 1.8 * PPM, 0, Math.PI);
    else ctx.arc(ftCx, ftCy, 1.8 * PPM, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 三分线：直线段 + 圆弧
    const cornerX = 6.6;
    const arcJoinZ = zRim - sign * Math.sqrt(COURT.threePointRadius ** 2 - cornerX ** 2);
    line(6);
    ctx.beginPath();
    ctx.moveTo(px(-cornerX), pz(zBase));
    ctx.lineTo(px(-cornerX), pz(arcJoinZ));
    ctx.moveTo(px(cornerX), pz(zBase));
    ctx.lineTo(px(cornerX), pz(arcJoinZ));
    ctx.stroke();
    const cx = px(0);
    const cy = pz(zRim);
    const r = COURT.threePointRadius * PPM;
    const aLeft = Math.atan2(pz(arcJoinZ) - cy, px(-cornerX) - cx);
    const aRight = Math.atan2(pz(arcJoinZ) - cy, px(cornerX) - cx);
    ctx.beginPath();
    if (sign === 1) {
      // +Z 端在画布下方，弧朝画布上方（角度从 aLeft≈-2.93 到 aRight≈-0.21）
      ctx.arc(cx, cy, r, aLeft, aRight);
    } else {
      ctx.arc(cx, cy, r, aRight, aLeft);
    }
    ctx.stroke();

    // 合理冲撞区（小弧）
    line(4, 'rgba(255,255,255,0.8)');
    ctx.beginPath();
    ctx.arc(cx, cy, 1.25 * PPM, sign === 1 ? Math.PI : 0, sign === 1 ? Math.PI * 2 : Math.PI);
    ctx.stroke();
  }

  return c;
}

/** 观众席点阵纹理 */
export function drawCrowdCanvas(seed = 7): HTMLCanvasElement {
  const W = 512;
  const H = 128;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#141b2b';
  ctx.fillRect(0, 0, W, H);
  let s = seed >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const palette = ['#e8eef7', '#ffd166', '#ef476f', '#06d6a0', '#4f9dff', '#ffffff', '#8d99ae', '#ff9f1c'];
  for (let row = 0; row < 6; row++) {
    for (let i = 0; i < 90; i++) {
      const x = rnd() * W;
      const y = 12 + row * 19 + rnd() * 8;
      ctx.fillStyle = palette[Math.floor(rnd() * palette.length)];
      ctx.globalAlpha = 0.55 + rnd() * 0.45;
      const r = 2.2 + rnd() * 2.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  return c;
}

/** LED 广告板纹理（offset 用于滚动） */
export function drawAdCanvas(ctx: CanvasRenderingContext2D, W: number, H: number, offset: number, accent: string): void {
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#0b1020');
  g.addColorStop(0.5, '#16233f');
  g.addColorStop(1, '#0b1020');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, 6);
  ctx.fillRect(0, H - 6, W, 6);
  ctx.save();
  ctx.translate(-(offset % 640), 0);
  ctx.font = `bold ${Math.round(H * 0.42)}px "Microsoft YaHei", sans-serif`;
  ctx.textBaseline = 'middle';
  const text = '滨江体育中心  ·  城市篮球联赛  ·  CAM-PLAN 机位规划  ·  ';
  ctx.fillStyle = '#ffffff';
  for (let x = 0; x < W + 640; x += 640) {
    ctx.fillText(text, x, H / 2 + 2);
  }
  ctx.restore();
}

/** 中央大屏画面（比分/回放/广告三种内容），clockSec 为比赛已进行时间 */
export function drawScreenCanvas(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  lighting: LightingState,
  clockSec: number,
  animTick: number,
): void {
  const power = lighting.screenPower;
  ctx.fillStyle = '#05070d';
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.35 + 0.65 * power;

  if (lighting.screenContent === 'score') {
    const remain = Math.max(0, 600 - clockSec);
    const mm = Math.floor(remain / 60);
    const ss = Math.floor(remain % 60);
    ctx.fillStyle = '#0a1428';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = lighting.screenColor;
    ctx.fillRect(0, 0, W, 10);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#9fb4d8';
    ctx.font = 'bold 34px "Microsoft YaHei", sans-serif';
    ctx.fillText('2026 城市篮球联赛 · 测试赛', W / 2, 52);
    // 比分
    ctx.font = 'bold 150px Arial, sans-serif';
    ctx.fillStyle = '#ff6b6b';
    ctx.fillText('52', W * 0.28, H * 0.52);
    ctx.fillStyle = '#5aa9ff';
    ctx.fillText('49', W * 0.72, H * 0.52);
    ctx.font = 'bold 64px Arial';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(':', W / 2, H * 0.5);
    // 队名
    ctx.font = 'bold 40px "Microsoft YaHei"';
    ctx.fillStyle = '#ff9d9d';
    ctx.fillText('红队 A', W * 0.28, H * 0.82);
    ctx.fillStyle = '#9dC8ff';
    ctx.fillText('蓝队 B', W * 0.72, H * 0.82);
    // 节次/时间
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 56px Arial';
    ctx.fillText(`Q4  ${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`, W / 2, H * 0.16);
  } else if (lighting.screenContent === 'replay') {
    ctx.fillStyle = '#101826';
    ctx.fillRect(0, 0, W, H);
    // 模拟回放画面：移动的球场色块 + REC
    const shift = (animTick * 12) % W;
    ctx.fillStyle = 'rgba(185,138,82,0.85)';
    ctx.fillRect(0, H * 0.25, W, H * 0.55);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 4;
    ctx.strokeRect(W * 0.1 + ((shift * 0.2) % 60), H * 0.25, W * 0.8, H * 0.55);
    ctx.fillStyle = '#ff3b3b';
    ctx.beginPath();
    ctx.arc(70, 60, 18 + Math.sin(animTick) * 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 40px Arial';
    ctx.textAlign = 'left';
    ctx.fillText('REC · 精彩回放', 100, 72);
    ctx.textAlign = 'center';
    ctx.font = 'bold 64px "Microsoft YaHei"';
    ctx.fillStyle = '#ffd166';
    ctx.fillText('REPLAY 慢动作', W / 2, H * 0.9);
  } else {
    drawAdCanvas(ctx, W, H, animTick * 30, lighting.screenColor);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 72px "Microsoft YaHei"';
    ctx.textAlign = 'center';
    ctx.fillText('城市篮球联赛 官方合作伙伴', W / 2, H * 0.5);
  }
  ctx.globalAlpha = 1;
}

/** 文字标签纹理（球员姓名/号码、机位编号），返回 DynamicTexture */
export function makeLabelTexture(
  scene: Scene,
  text: string,
  sub: string,
  color: string,
  w = 256,
  h = 96,
): DynamicTexture {
  const tex = new DynamicTexture(`label-${text}-${Math.random().toString(36).slice(2)}`, { width: w, height: h }, scene, false);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  // 底板
  const r = 18;
  ctx.fillStyle = 'rgba(8,12,22,0.78)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, r);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = 'bold 40px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, sub ? h * 0.36 : h / 2);
  if (sub) {
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
    ctx.fillText(sub, w / 2, h * 0.72);
  }
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** 把一个静态 canvas 包成 DynamicTexture 并立即绘制 */
export function textureFromCanvas(scene: Scene, canvas: HTMLCanvasElement, name: string): DynamicTexture {
  const tex = new DynamicTexture(name, { width: canvas.width, height: canvas.height }, scene, false);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.drawImage(canvas, 0, 0);
  tex.update();
  return tex;
}
