// 遮挡时间轴泳道图：某机位下 10 名球员在 10 分钟内的可见性/遮挡码，
// 篮架遮挡（红）/其他遮挡（橙）/部分遮挡（黄）/可见（绿），点击或拖拽跳转时刻。
import { store } from '../state/store';
import { formatTime } from '../core/vec';
import type { CameraAnalysis, VisCode } from '../core/types';

const LANE_H = 13;
const LABEL_W = 86;
const TOP_PAD = 22;
const BOTTOM_PAD = 18;

const CODE_FILL: Record<VisCode, string> = {
  0: 'rgba(70,80,105,0.35)',
  1: 'rgba(52,211,153,0.55)',
  2: '#ff3b3b',
  3: '#ff9f1c',
  4: '#ffd166',
};

export class TimelineStrip {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private ro: ResizeObserver | null = null;
  private cameraId: string;
  private dragging = false;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, cameraId: string) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.cameraId = cameraId;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    const loop = () => {
      if (this.destroyed) return;
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  setCamera(id: string): void {
    this.cameraId = id;
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
  }

  private resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth || 800;
    const lanes = store.tracking.players.length;
    const h = TOP_PAD + BOTTOM_PAD + lanes * LANE_H;
    this.canvas.style.height = `${h}px`;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private timeFromEvent(e: PointerEvent): number {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left - LABEL_W;
    const plotW = rect.width - LABEL_W - 8;
    const u = Math.max(0, Math.min(1, x / plotW));
    return u * store.duration;
  }

  private onDown = (e: PointerEvent): void => {
    this.dragging = true;
    store.seek(this.timeFromEvent(e));
  };
  private onMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    store.seek(this.timeFromEvent(e));
  };
  private onUp = (): void => {
    this.dragging = false;
  };

  private analysis(): CameraAnalysis | undefined {
    return store.analysis?.cameras.find((c) => c.cameraId === this.cameraId);
  }

  private draw(): void {
    const ctx = this.ctx;
    const w = this.canvas.clientWidth || 800;
    const lanes = store.tracking.players;
    const h = TOP_PAD + BOTTOM_PAD + lanes.length * LANE_H;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0a0f1c';
    ctx.fillRect(0, 0, w, h);

    const plotX = LABEL_W;
    const plotW = w - LABEL_W - 8;
    const plotH = lanes.length * LANE_H;

    // 时间刻度
    ctx.font = '10px monospace';
    ctx.fillStyle = 'rgba(160,175,205,0.8)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let t = 0; t <= store.duration; t += 60) {
      const x = plotX + (t / store.duration) * plotW;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.moveTo(x, TOP_PAD - 4);
      ctx.lineTo(x, TOP_PAD + plotH);
      ctx.stroke();
      ctx.fillText(formatTime(t, false), x, 4);
    }

    const cam = this.analysis();
    const N = store.tracking.frameCount;
    const P = lanes.length;

    lanes.forEach((p, i) => {
      const y = TOP_PAD + i * LANE_H;
      // 泳道背景
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.0)';
      ctx.fillRect(0, y, w, LANE_H);
      // 标签
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = '10px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = p.team === 'A' ? '#ff9d9d' : '#9dc8ff';
      ctx.fillText(`${p.jersey}·${p.name}`, 6, y + LANE_H / 2);

      if (!cam) {
        ctx.fillStyle = 'rgba(120,130,150,0.5)';
        ctx.font = '10px sans-serif';
        ctx.fillText('运行覆盖分析后显示逐帧遮挡时间线', plotX + 8, y + LANE_H / 2);
        return;
      }
      // 逐帧码着色（按帧列绘制）
      const colW = plotW / N;
      for (let f = 0; f < N; f++) {
        const code = cam.timeline.vis[f * P + i] as VisCode;
        if (code === 0) continue;
        ctx.fillStyle = CODE_FILL[code];
        ctx.fillRect(plotX + f * colW, y + 2, Math.max(1, colW + 0.5), LANE_H - 4);
      }
    });

    // 事件区间描边（篮架事件加粗红框）
    if (cam) {
      for (const ev of cam.events) {
        const pIdx = lanes.findIndex((p) => p.id === ev.playerId);
        if (pIdx < 0) continue;
        const y = TOP_PAD + pIdx * LANE_H;
        const x0 = plotX + (ev.startT / store.duration) * plotW;
        const x1 = plotX + (ev.endT / store.duration) * plotW;
        ctx.strokeStyle = ev.category === 'basket' ? '#ff2d2d' : 'rgba(255,159,28,0.9)';
        ctx.lineWidth = ev.category === 'basket' ? 1.6 : 1;
        ctx.strokeRect(x0, y + 1, Math.max(2, x1 - x0), LANE_H - 2);
      }
    }

    // 播放头
    const px = plotX + (store.time / store.duration) * plotW;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(px, TOP_PAD - 6);
    ctx.lineTo(px, TOP_PAD + plotH + 2);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(px, TOP_PAD - 8);
    ctx.lineTo(px - 5, TOP_PAD - 14);
    ctx.lineTo(px + 5, TOP_PAD - 14);
    ctx.closePath();
    ctx.fill();
  }
}
