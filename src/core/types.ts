// 全局共享类型定义 —— 纯数据，可被 Worker / 主线程 / 测试共用

/** 三维坐标（米，Y 轴向上；X 为球场宽度方向，Z 为球场长度方向） */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 机位支撑方式 */
export type SupportType = 'tripod' | 'steadicam' | 'jib' | 'cable';

export const SUPPORT_LABEL: Record<SupportType, string> = {
  tripod: '三脚架',
  steadicam: '斯坦尼康',
  jib: '摇臂',
  cable: '索道',
};

export const SUPPORT_ICON: Record<SupportType, string> = {
  tripod: '▲',
  steadicam: '◉',
  jib: '⌐',
  cable: '⛓',
};

/** 机身（摄像机本体）规格，录入机位库 */
export interface BodySpec {
  id: string;
  name: string;
  brand: string;
  /** 成像器宽度 mm（16:9 画幅），用于由焦距换算视场角 */
  sensorWidthMm: number;
  /** 镜头卡口 */
  mount: string;
  /** 机身重量 kg */
  weightKg: number;
  /** 该机身+标配套件可安装的支撑方式 */
  supports: SupportType[];
  /** 内置种子数据不可删除 */
  builtin?: boolean;
}

/** 镜头规格 */
export interface LensSpec {
  id: string;
  name: string;
  brand: string;
  focalMinMm: number;
  focalMaxMm: number;
  mount: string;
  builtin?: boolean;
}

/** 一个已布置的机位（方案中的摄像机位） */
export interface CameraRig {
  id: string;
  /** 机位编号，如 CAM-01 */
  code: string;
  name: string;
  /** 用途说明，如 主机位/全景 */
  purpose: string;
  bodyId: string;
  lensId: string;
  support: SupportType;
  /** 摄像机光心位置（米） */
  position: Vec3;
  /** 镜头指向目标点（米） */
  target: Vec3;
  /** 当前焦距 mm，必须在镜头范围内 */
  focalMm: number;
  /** 是否启用（参与预览/分析/切换台） */
  enabled: boolean;
  /** UI 标识色 */
  color: string;
}

/** 灯光与大屏状态（影响画面） */
export interface LightingState {
  lightsOn: boolean;
  /** 球馆灯光强度倍率 0.2~1.6 */
  arenaIntensity: number;
  /** 大屏亮度 0~1 */
  screenPower: number;
  /** 大屏主色（反光颜色） */
  screenColor: string;
  /** 大屏播放内容 */
  screenContent: 'score' | 'replay' | 'ad';
  /** 地板大屏反光 */
  reflection: boolean;
}

/** 方案记录（持久化到 IndexedDB） */
export interface PlanRecord {
  id: string;
  name: string;
  description: string;
  venueId: string;
  createdAt: number;
  updatedAt: number;
  rigs: CameraRig[];
  lighting: LightingState;
}

// ---------------- 遮挡几何 ----------------

export type OccluderCategory = 'basket' | 'stand' | 'adboard' | 'screen' | 'structure';

export const OCCLUDER_CATEGORY_LABEL: Record<OccluderCategory, string> = {
  basket: '篮架',
  stand: '看台/观众',
  adboard: '广告板',
  screen: '大屏',
  structure: '场馆结构',
};

/** 轴对齐包围盒遮挡体 */
export interface AabbOccluder {
  kind: 'aabb';
  id: string;
  label: string;
  category: OccluderCategory;
  min: Vec3;
  max: Vec3;
}

/** 竖直圆柱遮挡体（篮架立柱等） */
export interface CylOccluder {
  kind: 'cyl';
  id: string;
  label: string;
  category: OccluderCategory;
  cx: number;
  cz: number;
  radius: number;
  y0: number;
  y1: number;
}

export type Occluder = AabbOccluder | CylOccluder;

// ---------------- 比赛跟踪数据 ----------------

export type TeamSide = 'A' | 'B';

export interface PlayerTrack {
  id: string;
  jersey: number;
  name: string;
  team: TeamSide;
  role: string;
  /** 每帧脚底 X（米），长度 frameCount */
  xs: Float32Array;
  /** 每帧脚底 Z（米） */
  zs: Float32Array;
  /** 每帧脚底 Y（跳跃高度，米） */
  ys: Float32Array;
}

export interface BallTrack {
  xs: Float32Array;
  ys: Float32Array;
  zs: Float32Array;
}

export interface TrackingData {
  matchId: string;
  matchName: string;
  fps: number;
  durationSec: number;
  frameCount: number;
  players: PlayerTrack[];
  ball: BallTrack;
}

/** 某一时刻某球员的采样位置（含身体采样点） */
export interface PlayerPose {
  player: PlayerTrack;
  x: number;
  y: number;
  z: number;
}

// ---------------- 分析结果 ----------------

/** 覆盖格状态：0 视锥外 / 1 可见 / 2 被遮挡 */
export type CellStatus = 0 | 1 | 2;

export interface CoverageGrid {
  cameraId: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  step: number;
  nx: number;
  nz: number;
  /** nx*nz，行优先（z 行、x 列） */
  status: Uint8Array;
  /** 每格遮挡体序号+1（0 表示无） */
  blocker: Int32Array;
  visibleCells: number;
  occludedCells: number;
  insideCells: number;
  /** 球场矩形内可见格子比例 0~1 */
  coveragePct: number;
}

/** 单帧单球员可见性码 */
export type VisCode =
  | 0 // 不在视锥内
  | 1 // 可见
  | 2 // 被篮架遮挡（头部/躯干射线）
  | 3 // 被其他物体遮挡（头部/躯干）
  | 4; // 仅下肢被挡（部分遮挡）

export interface CameraTimeline {
  cameraId: string;
  /** frameCount * playerCount，VisCode */
  vis: Uint8Array;
  /** 对应的最近遮挡体序号+1，0 无 */
  blocker: Int16Array;
}

export interface OcclusionEvent {
  id: string;
  cameraId: string;
  cameraCode: string;
  playerId: string;
  playerName: string;
  jersey: number;
  team: TeamSide;
  startFrame: number;
  endFrame: number;
  startT: number;
  endT: number;
  durationSec: number;
  occluderId: string;
  occluderLabel: string;
  category: OccluderCategory;
  /** 触发遮挡的身体采样点 */
  sample: 'head' | 'chest' | 'hip';
}

export interface CameraAnalysis {
  cameraId: string;
  cameraCode: string;
  grid: CoverageGrid;
  timeline: CameraTimeline;
  events: OcclusionEvent[];
  stats: {
    coveragePct: number;
    basketBlockEvents: number;
    otherBlockEvents: number;
    /** 全部帧中球员处于可见状态的比例 */
    playerVisiblePct: number;
    /** 出现篮架遮挡的帧数 */
    basketBlockFrames: number;
  };
}

export interface AnalysisResult {
  createdAt: number;
  durationMs: number;
  gridStep: number;
  occluders: Occluder[];
  cameras: CameraAnalysis[];
  totalBasketEvents: number;
  totalEvents: number;
}

// ---------------- Worker 协议 ----------------

export interface AnalyzeRequest {
  id: number;
  type: 'analyze';
  rigs: CameraRig[];
  tracking: TrackingData;
  occluders: Occluder[];
  gridStep: number;
  bodies: BodySpec[];
  lenses: LensSpec[];
}

export interface ProgressMessage {
  id: number;
  type: 'progress';
  stage: string;
  pct: number;
}

export interface ResultMessage {
  id: number;
  type: 'result';
  result: AnalysisResult;
}

export interface ErrorMessage {
  id: number;
  type: 'error';
  message: string;
}

export type WorkerOutMessage = ProgressMessage | ResultMessage | ErrorMessage;
