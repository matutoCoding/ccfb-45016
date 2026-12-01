// 全局应用状态：轻量发布订阅 + 比赛回放时钟（rAF 驱动）
import { DEFAULT_BODIES, DEFAULT_LENSES, DEFAULT_LIGHTING, DEFAULT_RIGS, DEFAULT_PLAN_NAME, RIG_COLORS } from '../data/catalog';
import { generateTracking, MATCH_DURATION_SEC } from '../data/tracking';
import type {
  AnalysisResult,
  BodySpec,
  CameraRig,
  LightingState,
  LensSpec,
  PlanRecord,
} from '../core/types';
import type { VenueLayerId } from '../core/venue';
import { kvSetValue, loadBodies, loadLenses, kvGetValue } from '../data/db';

export type AnalysisStatus = 'idle' | 'running' | 'done' | 'error';

export interface PerfStats {
  fps: number;
  frameMs: number;
  /** 6 路预览时的渲染总耗时估计 */
  renderMs: number;
  scale: number; // Babylon hardwareScalingLevel
}

type Listener = () => void;
type TickListener = (time: number, playing: boolean) => void;

class AppStore {
  // 设备库
  bodies: BodySpec[] = structuredClone(DEFAULT_BODIES);
  lenses: LensSpec[] = structuredClone(DEFAULT_LENSES);

  // 当前工作方案（未保存的编辑态）
  planName = '滨江馆 · 联赛转播默认六机位方案';
  planDescription = '系统内置测试方案：6 个机位覆盖全场全景、空中俯拍、两端篮后特写、边线流动与看台角落。';
  rigs: CameraRig[] = structuredClone(DEFAULT_RIGS);
  lighting: LightingState = { ...DEFAULT_LIGHTING };

  // 比赛跟踪数据（单例，确定性生成）
  tracking = generateTracking();

  // 回放
  time = 0;
  playing = false;
  speed = 1;
  readonly duration = MATCH_DURATION_SEC;

  // 选择 / UI
  selectedCameraId = 'RIG-CAM01';
  aimPickMode = false;
  layers: Record<VenueLayerId, boolean> = {
    court: true,
    stands: true,
    baskets: true,
    screen: true,
    ads: true,
    lights: true,
  };

  // 分析
  analysis: AnalysisResult | null = null;
  analysisStatus: AnalysisStatus = 'idle';
  analysisProgress = { stage: '', pct: 0 };
  analysisGridStep = 0.5;
  /** 机位在分析后被修改 → 结果过期 */
  analysisDirty = false;
  analysisError = '';

  // 切换台
  programId = 'RIG-CAM01';
  previewId = 'RIG-CAM02';
  switchLog: Array<{ t: number; from: string; to: string; at: number }> = [];
  autoDirector = false;

  // 性能
  perf: PerfStats = { fps: 0, frameMs: 0, renderMs: 0, scale: 1 };
  shadowsEnabled = true;
  /** 覆盖图显示选项 */
  coverageOptions = { showGrid: true, showOccluded: true, showPlayers: true, showFrustum: true };

  private listeners = new Set<Listener>();
  private tickListeners = new Set<TickListener>();
  private clockStarted = false;
  private lastTs = 0;
  private draftTimer: ReturnType<typeof setTimeout> | null = null;

  // ---------- 订阅 ----------
  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(): void {
    this.listeners.forEach((fn) => fn());
    this.scheduleDraft();
  }
  onTick(fn: TickListener): () => void {
    this.tickListeners.add(fn);
    return () => this.tickListeners.delete(fn);
  }
  private emitTick(): void {
    this.tickListeners.forEach((fn) => fn(this.time, this.playing));
  }

  /** 启动回放时钟（全局只启动一次） */
  startClock(): void {
    if (this.clockStarted) return;
    this.clockStarted = true;
    const loop = (ts: number) => {
      if (!this.lastTs) this.lastTs = ts;
      const dt = Math.min(0.1, (ts - this.lastTs) / 1000);
      this.lastTs = ts;
      if (this.playing) {
        this.time += dt * this.speed;
        if (this.time >= this.duration) {
          this.time = this.duration;
          this.playing = false;
          this.emit();
        }
        this.emitTick();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ---------- 回放控制 ----------
  seek(t: number): void {
    this.time = Math.max(0, Math.min(this.duration, t));
    this.emitTick();
  }
  play(): void {
    if (this.time >= this.duration) this.time = 0;
    this.playing = true;
    this.emit();
  }
  pause(): void {
    this.playing = false;
    this.emit();
  }
  togglePlay(): void {
    this.playing ? this.pause() : this.play();
  }
  setSpeed(s: number): void {
    this.speed = s;
    this.emit();
  }

  // ---------- 机位编辑 ----------
  getRig(id: string): CameraRig | undefined {
    return this.rigs.find((r) => r.id === id);
  }
  getSelectedRig(): CameraRig {
    return this.getRig(this.selectedCameraId) ?? this.rigs[0];
  }
  selectCamera(id: string): void {
    this.selectedCameraId = id;
    this.emit();
  }
  updateRig(id: string, patch: Partial<CameraRig>): void {
    const rig = this.getRig(id);
    if (!rig) return;
    Object.assign(rig, patch);
    this.analysisDirty = true;
    this.emit();
  }
  addRig(): CameraRig {
    const n = this.rigs.length + 1;
    const id = `RIG-CUSTOM-${Date.now().toString(36)}`;
    const rig: CameraRig = {
      id,
      code: `CAM-${String(n).padStart(2, '0')}`,
      name: `新机位 ${n}`,
      purpose: '待填写用途',
      bodyId: this.bodies[0]?.id ?? DEFAULT_BODIES[0].id,
      lensId: this.lenses[0]?.id ?? DEFAULT_LENSES[0].id,
      support: 'tripod',
      position: { x: -10, y: 2.2, z: 6 },
      target: { x: 0, y: 1.2, z: 0 },
      focalMm: 12,
      enabled: true,
      color: RIG_COLORS[(n - 1) % RIG_COLORS.length],
    };
    this.rigs.push(rig);
    this.selectedCameraId = id;
    this.analysisDirty = true;
    this.emit();
    return rig;
  }
  removeRig(id: string): void {
    if (this.rigs.length <= 1) return;
    this.rigs = this.rigs.filter((r) => r.id !== id);
    if (this.selectedCameraId === id) this.selectedCameraId = this.rigs[0].id;
    if (this.programId === id) this.programId = this.rigs[0].id;
    if (this.previewId === id) this.previewId = this.rigs[0].id;
    this.analysisDirty = true;
    this.emit();
  }
  duplicateRig(id: string): CameraRig | null {
    const src = this.getRig(id);
    if (!src) return null;
    const copy: CameraRig = structuredClone(src);
    copy.id = `RIG-COPY-${Date.now().toString(36)}`;
    copy.code = `${src.code}B`;
    copy.name = `${src.name}（副本）`;
    copy.position = { ...src.position, x: src.position.x + 1.2 };
    this.rigs.push(copy);
    this.selectedCameraId = copy.id;
    this.analysisDirty = true;
    this.emit();
    return copy;
  }
  resetRigsToDefault(): void {
    this.rigs = structuredClone(DEFAULT_RIGS);
    this.selectedCameraId = 'RIG-CAM01';
    this.programId = 'RIG-CAM01';
    this.previewId = 'RIG-CAM02';
    this.planName = DEFAULT_PLAN_NAME;
    this.analysisDirty = true;
    this.emit();
  }
  loadPlanRecord(plan: PlanRecord): void {
    this.planName = plan.name;
    this.planDescription = plan.description;
    this.rigs = structuredClone(plan.rigs);
    this.lighting = { ...plan.lighting };
    this.selectedCameraId = this.rigs[0]?.id ?? 'RIG-CAM01';
    this.programId = this.rigs[0]?.id ?? 'RIG-CAM01';
    this.previewId = this.rigs[1]?.id ?? this.programId;
    this.analysisDirty = true;
    this.emit();
  }
  toPlanRecord(id = 'PLAN-WORKING', name?: string): PlanRecord {
    const now = Date.now();
    return {
      id,
      name: name ?? this.planName,
      description: this.planDescription,
      venueId: 'VENUE-BINJIANG-01',
      createdAt: this.analysis?.createdAt ?? now,
      updatedAt: now,
      rigs: structuredClone(this.rigs),
      lighting: { ...this.lighting },
    };
  }

  // ---------- 设备库 ----------
  setEquipment(bodies: BodySpec[], lenses: LensSpec[]): void {
    this.bodies = bodies;
    this.lenses = lenses;
    this.emit();
  }

  // ---------- 灯光 / 图层 / 选项 ----------
  setLighting(patch: Partial<LightingState>): void {
    Object.assign(this.lighting, patch);
    this.emit();
  }
  setLayer(id: VenueLayerId, on: boolean): void {
    this.layers[id] = on;
    this.emit();
  }
  toggleLayer(id: VenueLayerId): void {
    this.layers[id] = !this.layers[id];
    this.emit();
  }
  setCoverageOption<K extends keyof AppStore['coverageOptions']>(k: K, v: boolean): void {
    this.coverageOptions[k] = v;
    this.emit();
  }
  setShadows(on: boolean): void {
    this.shadowsEnabled = on;
    this.emit();
  }
  setPerf(p: Partial<PerfStats>): void {
    Object.assign(this.perf, p);
    // 性能数据高频更新，不触发页面重渲染（Stage/HUD 自行读取）
  }

  // ---------- 分析 ----------
  setAnalysisRunning(): void {
    this.analysisStatus = 'running';
    this.analysisProgress = { stage: '准备计算…', pct: 0 };
    this.analysisError = '';
    this.emit();
  }
  setAnalysisProgress(stage: string, pct: number): void {
    this.analysisProgress = { stage, pct };
    // 进度高频，直接通知订阅者但页面进度条可自行 rAF 读取；这里仍 emit（进度条组件订阅）
    this.emit();
  }
  setAnalysisResult(r: AnalysisResult): void {
    this.analysis = r;
    this.analysisStatus = 'done';
    this.analysisDirty = false;
    this.analysisProgress = { stage: '分析完成', pct: 100 };
    this.emit();
  }
  setAnalysisError(msg: string): void {
    this.analysisStatus = 'error';
    this.analysisError = msg;
    this.emit();
  }

  // ---------- 切换台 ----------
  setPreview(id: string): void {
    this.previewId = id;
    this.emit();
  }
  setProgram(id: string, record = true): void {
    const from = this.programId;
    this.programId = id;
    if (record && from !== id) {
      this.switchLog.unshift({ t: this.time, from, to: id, at: Date.now() });
      if (this.switchLog.length > 50) this.switchLog.length = 50;
    }
    this.emit();
  }
  /** 切出：把预览机位送上节目 */
  cut(): void {
    this.setProgram(this.previewId);
    // 切后把当前节目作为下一个预览的默认选择
    const idx = this.rigs.findIndex((r) => r.id === this.programId);
    const next = this.rigs[(idx + 1) % this.rigs.length];
    if (next && next.id !== this.programId) this.previewId = next.id;
    this.emit();
  }
  setAutoDirector(on: boolean): void {
    this.autoDirector = on;
    this.emit();
  }

  // ---------- 草稿自动保存（IndexedDB） ----------
  private scheduleDraft(): void {
    if (this.draftTimer) clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => {
      kvSetValue('draft-plan', this.toPlanRecord('PLAN-DRAFT')).catch(() => undefined);
    }, 600);
  }

  /** 启动时从 IndexedDB 恢复设备库与草稿 */
  async hydrate(): Promise<void> {
    try {
      const [bodies, lenses] = await Promise.all([loadBodies(), loadLenses()]);
      this.bodies = bodies;
      this.lenses = lenses;
    } catch (e) {
      console.warn('[db] 设备库加载失败，使用内置种子', e);
    }
    try {
      const draft = await kvGetValue<PlanRecord>('draft-plan');
      if (draft && Array.isArray(draft.rigs) && draft.rigs.length > 0) {
        this.loadPlanRecord(draft);
        this.planName = `${draft.name}（草稿）`;
      }
    } catch (e) {
      console.warn('[db] 草稿恢复失败', e);
    }
    this.emit();
  }
}

export const store = new AppStore();
