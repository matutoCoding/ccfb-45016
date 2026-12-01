// 二维俯视覆盖地图：场地/看台/遮挡体 footprint + 机位覆盖网格 + 视锥 + 球员实时状态
import { buildBasis, frustumCorners, FRUSTUM_EDGES } from '../core/cameraMath';
import { COURT, getOccluders } from '../core/venue';
import { store } from '../state/store';
import type { CameraAnalysis, OcclusionEvent, VisCode } from '../core/types';

const CAT_COLOR: Record<string, string> = {
  basket: 'rgba(255,93,93,0.85)',
  stand: 'rgba(120,140,180,0.30)',
  adboard: 'rgba(56,225,198,0.55)',
  screen: 'rgba(176,124,255,0.6)',
  structure: 'rgba(160,160,170,0.5)',
};

const CODE_COLOR: Record<VisCode, string> = {
  0: 'rgba(120,130,150,0.5)',
  1: '#34d399',
  2: '#ff3b3b',
  3: '#ff9f1c',
  4: '#ffd166',
};

export class CoverageMapView {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private ro: ResizeObserver | null = null;
  private selectedEventId: string | null = null;
  private cameraId: string;
  private onSeek?: (t: number) => void;
  private clickHandler: ((e: MouseEvent) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, cameraId: string, onSeek?: (t: number) => void) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.cameraId = cameraId;
    this.onSeek = onSeek;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    const loop = () => {
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  setCamera(id: string): void {
    this.cameraId = id;
  }
  setSelectedEvent(id: string | null): void {
    this.selectedEventId = id;
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    if (this.clickHandler) this.canvas.removeEventListener('click', this.clickHandler);
  }

  /** 点击地图：将点击位置映射到时间轴无关；这里用于点选球员（暂留） */
  private resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth || 600;
    const h = this.canvas.clientHeight || 500;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private transform() {
    const w = this.canvas.clientWidth || 600;
    const h = this.canvas.clientHeight || 500;
    const minX = -21.5;
    const maxX = 21.5;
    const minZ = -19.5;
    const maxZ = 19.5;
    const scale = Math.min((w - 24) / (maxX - minX), (h - 24) / (maxZ - minZ));
    const ox = (w - (maxX - minX) * scale) / 2 - minX * scale;
    const oy = (h - (maxZ - minZ) * scale) / 2 - minZ * scale;
    // 世界 (x,z) -> 画布 (X,Y)，画布 Y 向下对应世界 +Z
    return {
      scale,
      X: (x: number) => ox + x * scale,
      Y: (z: number) => oy + z * scale,
      w,
      h,
    };
  }

  private currentAnalysis(): CameraAnalysis | undefined {
    return store.analysis?.cameras.find((c) => c.cameraId === this.cameraId);
  }

  private draw(): void {
    const ctx = this.ctx;
    const T = this.transform();
    const { X, Y, scale } = T;
    const w = T.w;
    const h = T.h;
    ctx.clearRect(0, 0, w, h);
    // 背景
    ctx.fillStyle = '#0a0f1c';
    ctx.fillRect(0, 0, w, h);

    const occ = getOccluders();
    const selectedEvent: OcclusionEvent | undefined = store.analysis
      ?.cameras.flatMap((c) => c.events)
      .find((e) => e.id === this.selectedEventId);

    // 遮挡体 footprint
    for (const o of occ) {
      if (o.kind === 'aabb') {
        const isHi = selectedEvent?.occluderId === o.id;
        ctx.fillStyle = isHi ? 'rgba(255,60,60,0.55)' : CAT_COLOR[o.category] ?? 'rgba(150,150,160,0.4)';
        ctx.strokeStyle = isHi ? '#ff5050' : 'rgba(255,255,255,0.12)';
        ctx.lineWidth = isHi ? 2 : 1;
        ctx.fillRect(X(o.min.x), Y(o.max.z), (o.max.x - o.min.x) * scale, (o.max.z - o.min.z) * scale);
        ctx.strokeRect(X(o.min.x), Y(o.max.z), (o.max.x - o.min.x) * scale, (o.max.z - o.min.z) * scale);
      } else {
        const isHi = selectedEvent?.occluderId === o.id;
        ctx.beginPath();
        ctx.arc(X(o.cx), Y(o.cz), Math.max(2, o.radius * scale), 0, Math.PI * 2);
        ctx.fillStyle = isHi ? 'rgba(255,60,60,0.7)' : CAT_COLOR[o.category] ?? 'rgba(150,150,160,0.5)';
        ctx.fill();
        if (isHi) {
          ctx.strokeStyle = '#ff5050';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    }

    // 覆盖网格
    const cam = this.currentAnalysis();
    if (cam && store.coverageOptions.showGrid) {
      const g = cam.grid;
      const cw = (g.maxX - g.minX) / g.nx;
      const ch = (g.maxZ - g.minZ) / g.nz;
      for (let iz = 0; iz < g.nz; iz++) {
        for (let ix = 0; ix < g.nx; ix++) {
          const st = g.status[iz * g.nx + ix];
          if (st === 0) continue;
          ctx.fillStyle = st === 1 ? 'rgba(52,211,153,0.22)' : 'rgba(244,63,94,0.5)';
          ctx.fillRect(X(g.minX + ix * cw), Y(g.maxZ - (iz + 1) * ch), cw * scale + 0.6, ch * scale + 0.6);
        }
      }
    }

    // 场地
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(X(COURT.minX), Y(COURT.maxZ), COURT.width * scale, COURT.length * scale);
    ctx.beginPath();
    ctx.moveTo(X(COURT.minX), Y(0));
    ctx.lineTo(X(COURT.maxX), Y(0));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(X(0), Y(0), COURT.centerCircleRadius * scale, 0, Math.PI * 2);
    ctx.stroke();
    // 禁区 + 篮圈
    for (const sign of [1, -1] as const) {
      const zBase = 14 * sign;
      const zFt = COURT.freeThrowZPlus * sign;
      ctx.strokeRect(
        X(-COURT.laneHalfWidth),
        Y(Math.max(zBase, zFt)),
        COURT.laneHalfWidth * 2 * scale,
        Math.abs(zBase - zFt) * scale,
      );
      ctx.beginPath();
      ctx.arc(X(0), Y(COURT.rimZPlus * sign), COURT.rimRadius * scale + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ff7a1a';
      ctx.fill();
    }

    // 视锥投影
    const rig = store.getRig(this.cameraId);
    if (rig && store.coverageOptions.showFrustum) {
      const body = store.bodies.find((b) => b.id === rig.bodyId);
      const lens = store.lenses.find((l) => l.id === rig.lensId);
      const basis = buildBasis(rig, 16 / 9, body, lens);
      const range = Math.min(38, Math.max(10, Math.hypot(rig.target.x - rig.position.x, rig.target.z - rig.position.z) * 1.5));
      const corners = frustumCorners(basis, range);
      ctx.strokeStyle = rig.color;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 1.4;
      for (const [a, b] of FRUSTUM_EDGES) {
        ctx.beginPath();
        ctx.moveTo(X(corners[a].x), Y(corners[a].z));
        ctx.lineTo(X(corners[b].x), Y(corners[b].z));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // 相机图标
      const cx = X(rig.position.x);
      const cy = Y(rig.position.z);
      ctx.save();
      ctx.translate(cx, cy);
      const ang = Math.atan2(Y(rig.target.z) - cy, X(rig.target.x) - cx);
      ctx.rotate(ang);
      ctx.fillStyle = rig.color;
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-7, -6);
      ctx.lineTo(-7, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(rig.code, cx, cy - 12);
    }

    // 球员（当前时刻）
    const f = Math.max(0, Math.min(store.tracking.frameCount - 1, Math.round(store.time * store.tracking.fps)));
    const timeline = cam?.timeline;
    const P = store.tracking.players.length;
    if (store.coverageOptions.showPlayers) {
      for (const p of store.tracking.players) {
        const px = X(p.xs[f]);
        const py = Y(p.zs[f]);
        const idx = store.tracking.players.indexOf(p);
        const code = (timeline?.vis[f * P + idx] ?? 1) as VisCode;
        const color = this.cameraId === store.selectedCameraId ? CODE_COLOR[code] : p.team === 'A' ? '#ff6b6b' : '#5aa9ff';
        ctx.beginPath();
        ctx.arc(px, py, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = p.team === 'A' ? '#e5484d' : '#4f9dff';
        ctx.fill();
        ctx.lineWidth = code === 2 || code === 3 ? 2.5 : 1.2;
        ctx.strokeStyle = CODE_COLOR[code];
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(p.jersey), px, py + 0.5);
      }
      // 球
      const b = store.tracking.ball;
      ctx.beginPath();
      ctx.arc(X(b.xs[f]), Y(b.zs[f]), 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ff9f1c';
      ctx.fill();
    }

    // 选中事件脉冲圈（在涉事球员当前/事件时刻位置 —— 用事件中点帧）
    if (selectedEvent) {
      const ef = Math.round((selectedEvent.startFrame + selectedEvent.endFrame) / 2);
      const pl = store.tracking.players.find((p) => p.id === selectedEvent.playerId);
      if (pl) {
        const px = X(pl.xs[ef]);
        const py = Y(pl.zs[ef]);
        const pulse = 8 + 3 * Math.sin(performance.now() / 150);
        ctx.beginPath();
        ctx.arc(px, py, pulse + 6, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,80,80,0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // 图例
    this.drawLegend(ctx, w, h);
  }

  private drawLegend(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const items: Array<[string, string]> = [
      ['可见区域', 'rgba(52,211,153,0.5)'],
      ['遮挡格子', 'rgba(244,63,94,0.7)'],
      ['篮架', CAT_COLOR.basket],
      ['观众/看台', CAT_COLOR.stand],
      ['广告板', CAT_COLOR.adboard],
      ['大屏', CAT_COLOR.screen],
    ];
    ctx.font = '11px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let y = h - 14 - items.length * 16;
    ctx.fillStyle = 'rgba(10,15,28,0.72)';
    ctx.fillRect(8, y - 10, 132, items.length * 16 + 14);
    for (const [label, color] of items) {
      ctx.fillStyle = color;
      ctx.fillRect(14, y - 5, 12, 10);
      ctx.fillStyle = 'rgba(230,238,255,0.9)';
      ctx.fillText(label, 32, y);
      y += 16;
    }
    void w;
  }
}
