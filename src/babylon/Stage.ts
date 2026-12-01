// Babylon 舞台单例：唯一 Engine/Scene，负责四种页面布局的渲染、
// 六机位多视口同屏、3D 拖拽布置、回放演员同步、帧率监测与分辨率自适应。
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Matrix } from '@babylonjs/core';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { buildVenue, type VenueHandles } from './VenueBuilder';
import { buildActors, type ActorHandles } from './Actors';
import { buildRigLayer, type RigLayerHandles } from './RigLayer';
import { store } from '../state/store';
import { LAYER_IDS } from './layerIds';
import type { CameraRig, VisCode } from '../core/types';

export type StageMode = 'venue' | 'edit' | 'preview' | 'switcher';

export interface CssRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface DragState {
  kind: 'rig' | 'target';
  rigId: string;
  planeY: number;
}

const GRID_COLS = 3;
const GRID_ROWS = 2;
const GAP = 10;

export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly engine: Engine;
  readonly scene: Scene;
  readonly arcCam: ArcRotateCamera;
  readonly venue: VenueHandles;
  readonly actors: ActorHandles;
  readonly rigLayer: RigLayerHandles;

  mode: StageMode = 'venue';
  highlightId: string | null = null;

  /** 最近一次布局的 CSS 像素矩形（供 HTML 覆盖层对齐） */
  layoutCss = new Map<string, CssRect>();
  layoutCells = new Map<string, CssRect>();
  pipCss: CssRect | null = null;

  private slot: HTMLElement | null = null;
  private resizeObs: ResizeObserver | null = null;
  private drag: DragState | null = null;
  private lightSig = '';
  private shadowOn = true;
  private lastTexUpdate = 0;
  private lastAdUpdate = 0;
  private lastNow = performance.now();
  private frameCount = 0;
  private fpsAccum = 0;
  private fps = 60;
  private renderMsEMA = 4;
  private lastPerfReport = 0;
  private lastAdapt = 0;
  private scaleLevel = 1;
  private disposed = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.touchAction = 'none';
    this.canvas.style.outline = 'none';
    this.canvas.dataset.stageCanvas = '1';

    this.engine = new Engine(this.canvas, true, {
      antialias: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
      adaptToDeviceRatio: false,
    });
    this.engine.setHardwareScalingLevel(1);

    this.scene = new Scene(this.engine);
    this.scene.skipPointerMovePicking = false;

    this.arcCam = new ArcRotateCamera('editor-arc', -Math.PI / 2, 0.95, 22, new Vector3(0, 1, 0), this.scene);
    this.arcCam.lowerRadiusLimit = 4;
    this.arcCam.upperRadiusLimit = 40;
    this.arcCam.lowerBetaLimit = 0.12;
    this.arcCam.upperBetaLimit = Math.PI / 2 - 0.03;
    this.arcCam.wheelDeltaPercentage = 0.012;
    this.arcCam.pinchDeltaPercentage = 0.012;
    this.arcCam.attachControl();
    this.scene.activeCamera = this.arcCam;

    this.venue = buildVenue(this.scene);
    this.actors = buildActors(this.scene, store.tracking);
    this.rigLayer = buildRigLayer(this.scene, store.rigs, store.bodies, store.lenses);

    // 球员与球投射阴影
    for (const a of this.actors.players.values()) {
      this.venue.addShadowCaster(a.body);
      this.venue.addShadowCaster(a.head);
    }
    this.venue.addShadowCaster(this.actors.ball);

    this.bindPointer();
    this.bindWindowDrag();

    this.engine.runRenderLoop(() => this.frame());
    window.addEventListener('resize', this.onWindowResize);
  }

  // ---------------- 挂载 / 尺寸 ----------------
  attach(slot: HTMLElement): void {
    this.slot = slot;
    if (this.canvas.parentElement !== slot) slot.appendChild(this.canvas);
    this.canvas.getBoundingClientRect();
    this.engine.resize();
    if (this.resizeObs) this.resizeObs.disconnect();
    this.resizeObs = new ResizeObserver(() => this.engine.resize());
    this.resizeObs.observe(this.canvas);
  }

  private onWindowResize = (): void => {
    this.engine.resize();
  };

  setMode(mode: StageMode): void {
    this.mode = mode;
    if (mode === 'preview' || mode === 'switcher') {
      this.arcCam.detachControl();
    } else {
      try {
        this.arcCam.attachControl();
      } catch {
        /* 已挂载 */
      }
    }
    this.engine.resize();
  }

  setVenueView(name: 'overview' | 'top' | 'sideline-east' | 'sideline-west' | 'behind-plus' | 'behind-minus'): void {
    const cam = this.arcCam;
    cam.setTarget(new Vector3(0, 1, 0));
    switch (name) {
      case 'overview':
        cam.alpha = -Math.PI / 2;
        cam.beta = 0.95;
        cam.radius = 22;
        cam.target = new Vector3(0, 1, 0);
        break;
      case 'top':
        cam.alpha = 0;
        cam.beta = 0.16;
        cam.radius = 15;
        cam.setTarget(new Vector3(0, 0, 0));
        break;
      case 'sideline-west':
        cam.alpha = -Math.PI / 2;
        cam.beta = 1.15;
        cam.radius = 16;
        break;
      case 'sideline-east':
        cam.alpha = Math.PI / 2;
        cam.beta = 1.15;
        cam.radius = 16;
        break;
      case 'behind-plus':
        cam.alpha = 0;
        cam.beta = 0.9;
        cam.radius = 8;
        cam.setTarget(new Vector3(0, 2.2, 12.5));
        break;
      case 'behind-minus':
        cam.alpha = Math.PI;
        cam.beta = 0.9;
        cam.radius = 8;
        cam.setTarget(new Vector3(0, 2.2, -12.5));
        break;
    }
  }

  setHighlight(id: string | null): void {
    this.highlightId = id;
  }

  // ---------------- 指针拖拽布置 ----------------
  private bindPointer(): void {
    this.scene.onPointerObservable.add((info) => {
      if (this.mode !== 'edit') return;
      if (info.type === PointerEventTypes.POINTERDOWN) {
        const ev = info.event as PointerEvent;
        const pick = this.pickAt(ev.clientX, ev.clientY);
        if (!pick || !pick.hit?.pickedMesh) return;
        const mesh = pick.hit.pickedMesh as AbstractMesh;
        const meta = mesh.metadata as { rigId?: string; role?: 'rig' | 'target' } | undefined;

        // 瞄准拾取模式：点击场地设置指向
        if (store.aimPickMode && mesh === this.venue.courtMesh) {
          const p = pick.hit.pickedPoint;
          const rig = store.getSelectedRig();
          if (p && rig) {
            store.updateRig(rig.id, { target: { x: +p.x.toFixed(2), y: rig.target.y, z: +p.z.toFixed(2) } });
          }
          store.aimPickMode = false;
          store.emit();
          return;
        }

        if (meta?.rigId && (meta.role === 'rig' || meta.role === 'target')) {
          const rig = store.getRig(meta.rigId);
          if (!rig) return;
          store.selectCamera(meta.rigId);
          this.drag = {
            kind: meta.role,
            rigId: meta.rigId,
            planeY: meta.role === 'rig' ? rig.position.y : rig.target.y,
          };
          try {
            this.arcCam.detachControl();
          } catch {
            /* noop */
          }
          this.canvas.style.cursor = 'grabbing';
        }
      } else if (info.type === PointerEventTypes.POINTERMOVE && !this.drag) {
        const ev = info.event as PointerEvent;
        const pick = this.pickAt(ev.clientX, ev.clientY);
        const meta = pick?.hit?.pickedMesh?.metadata as { role?: string } | undefined;
        this.canvas.style.cursor = meta?.role === 'rig' || meta?.role === 'target' ? 'grab' : 'default';
      } else if (info.type === PointerEventTypes.POINTERUP) {
        this.endDrag();
      }
    });
  }

  private bindWindowDrag(): void {
    window.addEventListener('pointermove', (e) => {
      if (!this.drag || this.mode !== 'edit') return;
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const ray = this.scene.createPickingRay(x, y, Matrix.Identity(), this.arcCam);
      const plane = new Plane(0, 1, 0, -this.drag.planeY);
      const t = ray.intersectsPlane(plane);
      if (t === null || !isFinite(t)) return;
      const p = ray.origin.add(ray.direction.scale(t));
      const rig = store.getRig(this.drag.rigId);
      if (!rig) return;
      const clampX = Math.max(-21.5, Math.min(21.5, p.x));
      const clampZ = Math.max(-19.5, Math.min(19.5, p.z));
      if (this.drag.kind === 'rig') {
        store.updateRig(rig.id, { position: { x: +clampX.toFixed(2), y: rig.position.y, z: +clampZ.toFixed(2) } });
      } else {
        store.updateRig(rig.id, { target: { x: +clampX.toFixed(2), y: rig.target.y, z: +clampZ.toFixed(2) } });
      }
    });
    window.addEventListener('pointerup', () => this.endDrag());
  }

  private endDrag(): void {
    if (!this.drag) return;
    this.drag = null;
    this.canvas.style.cursor = 'default';
    if (this.mode === 'edit') {
      try {
        this.arcCam.attachControl();
      } catch {
        /* noop */
      }
    }
  }

  private pickAt(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const predicate = (m: AbstractMesh) => {
      const meta = m.metadata as { rigId?: string } | undefined;
      return Boolean(meta?.rigId) || m === this.venue.courtMesh;
    };
    const hit = this.scene.pick(x, y, predicate, undefined, this.arcCam);
    return { hit };
  }

  // ---------------- 每帧布局与渲染 ----------------
  private frame(): void {
    if (this.disposed) return;
    const now = performance.now();
    const dt = now - this.lastNow;
    this.lastNow = now;
    this.frameCount++;
    this.fpsAccum += dt;

    if (!this.canvas.isConnected || this.canvas.clientWidth < 4 || this.canvas.clientHeight < 4) return;

    // 同步世界状态
    this.actors.update(store.time);
    this.rigLayer.sync(store.rigs, store.bodies, store.lenses);

    const lsig = JSON.stringify(store.lighting);
    if (lsig !== this.lightSig) {
      this.venue.applyLighting(store.lighting);
      this.lightSig = lsig;
    }
    for (const id of LAYER_IDS) this.venue.setLayerVisible(id, store.layers[id]);

    if (now - this.lastTexUpdate > 200) {
      this.venue.updateScreen(store.lighting, store.time, now / 1000);
      this.lastTexUpdate = now;
    }
    if (now - this.lastAdUpdate > 140) {
      this.venue.updateAds((now / 1000) * 46);
      this.lastAdUpdate = now;
    }
    if (store.shadowsEnabled !== this.shadowOn) {
      this.venue.setShadows(store.shadowsEnabled);
      this.shadowOn = store.shadowsEnabled;
    }

    this.updateOcclusionMarks();
    this.venue.showHighlight(this.highlightId, now / 1000);

    this.configureLayout();

    const t0 = performance.now();
    this.scene.render();
    const renderDt = performance.now() - t0;
    this.renderMsEMA = this.renderMsEMA * 0.9 + renderDt * 0.1;

    // FPS 统计 + 自适应分辨率（保护六机位 30 帧目标）
    if (this.fpsAccum >= 500) {
      this.fps = (this.frameCount * 1000) / this.fpsAccum;
      this.frameCount = 0;
      this.fpsAccum = 0;
      if (now - this.lastAdapt > 1500) {
        this.lastAdapt = now;
        if (this.fps < 45 && this.scaleLevel < 3) {
          this.scaleLevel = Math.min(3, +(this.scaleLevel + 0.5).toFixed(2));
          this.engine.setHardwareScalingLevel(this.scaleLevel);
        } else if (this.fps > 55 && this.scaleLevel > 1) {
          this.scaleLevel = Math.max(1, +(this.scaleLevel - 0.25).toFixed(2));
          this.engine.setHardwareScalingLevel(this.scaleLevel);
        }
      }
    }
    if (now - this.lastPerfReport > 500) {
      this.lastPerfReport = now;
      store.setPerf({ fps: Math.round(this.fps), frameMs: +(1000 / Math.max(1, this.fps)).toFixed(1), renderMs: +this.renderMsEMA.toFixed(1), scale: this.scaleLevel });
    }
  }

  private updateOcclusionMarks(): void {
    const codes = new Map<string, VisCode>();
    const result = store.analysis;
    if (result) {
      const camAnalysis = result.cameras.find((c) => c.cameraId === store.selectedCameraId);
      if (camAnalysis) {
        const P = store.tracking.players.length;
        const f = Math.max(0, Math.min(store.tracking.frameCount - 1, Math.round(store.time * store.tracking.fps)));
        store.tracking.players.forEach((p, i) => {
          codes.set(p.id, camAnalysis.timeline.vis[f * P + i] as VisCode);
        });
      }
    }
    this.actors.updateMarks(codes);
  }

  /** 把 16:9 画面 contain 进 CSS 像素矩形，返回 Babylon 归一化 Viewport 与 CSS 矩形 */
  private fit16x9(rect: CssRect): { vp: Viewport; css: CssRect } {
    const aspect = 16 / 9;
    let w = rect.width;
    let h = w / aspect;
    if (h > rect.height) {
      h = rect.height;
      w = h * aspect;
    }
    const left = rect.left + (rect.width - w) / 2;
    const top = rect.top + (rect.height - h) / 2;
    const cw = this.canvas.clientWidth || 1;
    const ch = this.canvas.clientHeight || 1;
    return {
      vp: new Viewport(left / cw, 1 - (top + h) / ch, w / cw, h / ch),
      css: { left, top, width: w, height: h },
    };
  }

  private configureLayout(): void {
    const cw = this.canvas.clientWidth;
    const ch = this.canvas.clientHeight;
    if (cw < 4 || ch < 4) return;
    this.layoutCss.clear();
    this.layoutCells.clear();
    this.pipCss = null;

    const allCams = store.rigs;

    if (this.mode === 'venue') {
      this.scene.activeCameras = null;
      this.scene.activeCamera = this.arcCam;
      this.arcCam.viewport = new Viewport(0, 0, 1, 1);
      return;
    }

    if (this.mode === 'edit') {
      this.arcCam.viewport = new Viewport(0, 0, 1, 1);
      const selected = store.getSelectedRig();
      const rigVisual = this.rigLayer.rigs.get(selected.id);
      if (rigVisual) {
        const pw = Math.min(400, cw * 0.3);
        const ph = (pw * 9) / 16;
        const margin = 14;
        const rect: CssRect = { left: cw - pw - margin, top: ch - ph - margin, width: pw, height: ph };
        const { vp, css } = this.fit16x9(rect);
        rigVisual.camera.viewport = vp;
        this.pipCss = css;
        this.layoutCss.set(selected.id, css);
        this.scene.activeCameras = [this.arcCam, rigVisual.camera];
      } else {
        this.scene.activeCameras = null;
        this.scene.activeCamera = this.arcCam;
      }
      return;
    }

    if (this.mode === 'preview') {
      const selected = store.getSelectedRig();
      const rigVisual = this.rigLayer.rigs.get(selected.id);
      this.scene.activeCameras = null;
      if (rigVisual) {
        const rect: CssRect = { left: 0, top: 0, width: cw, height: ch };
        const { vp, css } = this.fit16x9(rect);
        rigVisual.camera.viewport = vp;
        this.layoutCss.set(selected.id, css);
        this.scene.activeCamera = rigVisual.camera;
      } else {
        this.scene.activeCamera = this.arcCam;
      }
      return;
    }

    // switcher：3×2 六宫格，每格内 16:9 适配
    const enabled = allCams.filter((r) => r.enabled);
    const cams: typeof this.scene.activeCameras = [];
    for (let i = 0; i < GRID_COLS * GRID_ROWS; i++) {
      const col = i % GRID_COLS;
      const row = Math.floor(i / GRID_COLS);
      const cell: CssRect = {
        left: GAP + col * ((cw - GAP * (GRID_COLS + 1)) / GRID_COLS + GAP),
        top: GAP + row * ((ch - GAP * (GRID_ROWS + 1)) / GRID_ROWS + GAP),
        width: (cw - GAP * (GRID_COLS + 1)) / GRID_COLS,
        height: (ch - GAP * (GRID_ROWS + 1)) / GRID_ROWS,
      };
      if (i < enabled.length) {
        const rig = enabled[i];
        const v = this.rigLayer.rigs.get(rig.id);
        if (v) {
          const { vp, css } = this.fit16x9(cell);
          v.camera.viewport = vp;
          cams.push(v.camera);
          this.layoutCss.set(rig.id, css);
          this.layoutCells.set(rig.id, cell);
        }
      }
    }
    this.scene.activeCameras = cams.length ? cams : null;
    this.scene.activeCamera = this.arcCam;
  }

  /** 供 UI 覆盖层每帧读取的布局快照（CSS 像素，相对 canvas） */
  getLayoutSnapshot() {
    return {
      css: new Map(this.layoutCss),
      cells: new Map(this.layoutCells),
      pip: this.pipCss ? { ...this.pipCss } : null,
      canvasW: this.canvas.clientWidth,
      canvasH: this.canvas.clientHeight,
    };
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener('resize', this.onWindowResize);
    this.resizeObs?.disconnect();
    this.engine.stopRenderLoop();
    this.rigLayer.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}

let stageInstance: Stage | null = null;
export function getStage(): Stage {
  if (!stageInstance) stageInstance = new Stage();
  return stageInstance;
}
