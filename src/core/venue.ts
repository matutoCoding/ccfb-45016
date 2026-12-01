// 测试场馆图纸规格（自造）：滨江体育中心体育馆 · 篮球联赛
// 这是唯一场馆几何数据源：Babylon 场景搭建与 Web Worker 遮挡计算都从这里取数，
// 保证画面里看到的篮架/看台/广告板与射线求交的遮挡体完全一致。
import type { Occluder, Vec3 } from './types';

export const VENUE_ID = 'VENUE-BINJIANG-01';
export const VENUE_NAME = '滨江体育中心体育馆';
export const VENUE_SUBTITLE = '测试图纸 · 篮球联赛转播规划用馆';

/** 标准 FIBA 场地尺寸（米），X=宽（边线方向），Z=长（底线方向），Y=向上 */
export const COURT = {
  length: 28, // Z 向
  width: 15, // X 向
  minX: -7.5,
  maxX: 7.5,
  minZ: -14,
  maxZ: 14,
  rimHeight: 3.05,
  rimRadius: 0.225,
  /** 篮圈中心 Z（距底线 1.575m，篮圈距端线内沿） */
  rimZPlus: 12.425,
  /** 背板正面（朝场内）Z */
  boardFrontZPlus: 12.76,
  boardCenterZPlus: 12.8,
  boardHalfWidth: 0.9, // 板宽 1.8
  boardBottomY: 2.9,
  boardTopY: 3.95,
  /** 罚球线 Z（距底线 5.8m） */
  freeThrowZPlus: 8.2,
  laneHalfWidth: 2.45, // 禁区宽 4.9
  threePointRadius: 6.75,
  centerCircleRadius: 1.8,
};

export const WORLD = {
  /** 地板（含外围通道）范围 */
  floorMinX: -22,
  floorMaxX: 22,
  floorMinZ: -20,
  floorMaxZ: 20,
  /** 屋顶高度 */
  roofY: 16.5,
};

/** 看台参数：两侧长边各 12 排，两端各 6 排，阶梯上升 */
export const STAND = {
  sideRows: 12,
  endRows: 6,
  rowDepth: 0.95,
  rowRise: 0.55,
  firstSideFrontX: 8.7, // 第一排前缘距场地中心的 X 绝对值
  firstEndFrontZ: 15.7, // 第一排前缘距场地中心的 Z 绝对值
  firstRowBaseY: 0.25,
  /** 观众身体带相对排面的高度范围（坐姿躯干+头） */
  crowdYOffsetLow: 0.12,
  crowdYOffsetHigh: 1.25,
  /** 长边看台 Z 向分段（中间留中场通道） */
  sideSegments: [
    [-13.8, -0.75],
    [0.75, 13.8],
  ] as Array<[number, number]>,
  /** 端线看台 X 向分段（中间留篮架/摄影通道） */
  endSegments: [
    [-7.6, -1.1],
    [1.1, 7.6],
  ] as Array<[number, number]>,
};

export const SCREEN = {
  center: { x: 0, y: 11.9, z: 0 } as Vec3,
  halfX: 3.4,
  halfY: 1.7, // 屏幕体 Y 半高（10.2 ~ 13.6）
  halfZ: 3.4,
};

export const AD_BOARD = {
  /** 长边 LED 广告板（边线外） */
  sideX: 7.95,
  thickness: 0.16,
  y0: 0.08,
  y1: 1.05,
  zMin: -13.6,
  zMax: 13.6,
  /** 端线广告板 */
  endZ: 15.3,
  endXHalf: 6.5,
  endY1: 1.0,
};

const box = (
  id: string,
  label: string,
  category: Occluder['category'],
  min: Vec3,
  max: Vec3,
): Occluder => ({ kind: 'aabb', id, label, category, min, max });

/**
 * 构建全部遮挡体（与场景网格一一对应）。
 * 顺序稳定，Worker 分析结果中的 blocker 索引即此数组下标 +1。
 */
export function buildOccluders(): Occluder[] {
  const list: Occluder[] = [];

  // ---------- 两套篮架（+Z / -Z 对称） ----------
  for (const sign of [1, -1] as const) {
    const tag = sign === 1 ? 'PLUS' : 'MINUS';
    const zBoard = COURT.boardCenterZPlus * sign;
    const zBoardHalfT = 0.04;
    // 背板（钢化玻璃，转播遮挡计算中视为实体）
    list.push(
      box(
        `BASKET-${tag}-BOARD`,
        `${sign === 1 ? '东端' : '西端'}篮架·背板`,
        'basket',
        { x: -COURT.boardHalfWidth - 0.05, y: COURT.boardBottomY - 0.02, z: zBoard - zBoardHalfT },
        { x: COURT.boardHalfWidth + 0.05, y: COURT.boardTopY + 0.03, z: zBoard + zBoardHalfT },
      ),
    );
    // 篮圈附近的支架/连接臂（背板到立柱）
    const armZ0 = Math.min(COURT.boardCenterZPlus, 14.6) * sign;
    const armZ1 = Math.max(COURT.boardCenterZPlus, 14.6) * sign;
    list.push(
      box(
        `BASKET-${tag}-ARM`,
        `${sign === 1 ? '东端' : '西端'}篮架·悬臂`,
        'basket',
        { x: -0.14, y: 3.42, z: Math.min(armZ0, armZ1) },
        { x: 0.14, y: 3.78, z: Math.max(armZ0, armZ1) },
      ),
    );
    // 立柱（竖直圆柱）
    list.push({
      kind: 'cyl',
      id: `BASKET-${tag}-POLE`,
      label: `${sign === 1 ? '东端' : '西端'}篮架·立柱`,
      category: 'basket',
      cx: 0,
      cz: 14.55 * sign,
      radius: 0.17,
      y0: 0,
      y1: 3.72,
    });
    // 底座护垫（粗大的箱体）
    const baseZ0 = 13.3 * sign;
    const baseZ1 = 15.05 * sign;
    list.push(
      box(
        `BASKET-${tag}-BASE`,
        `${sign === 1 ? '东端' : '西端'}篮架·底座护垫`,
        'basket',
        { x: -1.35, y: 0.05, z: Math.min(baseZ0, baseZ1) },
        { x: 1.35, y: 1.08, z: Math.max(baseZ0, baseZ1) },
      ),
    );
  }

  // ---------- 长边看台（X=±），每排：阶梯结构 + 观众身体带 ----------
  for (const sx of [1, -1] as const) {
    const sideName = sx === 1 ? '东侧' : '西侧';
    for (let i = 0; i < STAND.sideRows; i++) {
      const centerX = sx * (STAND.firstSideFrontX + STAND.rowDepth / 2 + i * STAND.rowDepth);
      const baseY = STAND.firstRowBaseY + i * STAND.rowRise;
      const xLo = centerX - STAND.rowDepth / 2 + 0.04;
      const xHi = centerX + STAND.rowDepth / 2 - 0.04;
      for (let s = 0; s < STAND.sideSegments.length; s++) {
        const [z0, z1] = STAND.sideSegments[s];
        const segTag = `${sideName}看台·第${i + 1}排·段${s + 1}`;
        // 阶梯混凝土/座椅结构
        list.push(
          box(
            `STAND-${sx > 0 ? 'E' : 'W'}-R${i + 1}-TIER-${s + 1}`,
            `${segTag}·台阶`,
            'stand',
            { x: Math.min(xLo, xHi), y: 0, z: z0 },
            { x: Math.max(xLo, xHi), y: baseY + 0.06, z: z1 },
          ),
        );
        // 观众（坐姿身体 + 头部的实体带）
        list.push(
          box(
            `STAND-${sx > 0 ? 'E' : 'W'}-R${i + 1}-CROWD-${s + 1}`,
            `${segTag}·观众`,
            'stand',
            { x: Math.min(xLo + 0.03, xHi - 0.03), y: baseY + STAND.crowdYOffsetLow, z: z0 + 0.05 },
            { x: Math.max(xLo + 0.03, xHi - 0.03), y: baseY + STAND.crowdYOffsetHigh, z: z1 - 0.05 },
          ),
        );
      }
    }
  }

  // ---------- 端线看台（Z=±） ----------
  for (const sz of [1, -1] as const) {
    const endName = sz === 1 ? '东端' : '西端';
    for (let j = 0; j < STAND.endRows; j++) {
      const centerZ = sz * (STAND.firstEndFrontZ + STAND.rowDepth / 2 + j * STAND.rowDepth);
      const baseY = STAND.firstRowBaseY + j * STAND.rowRise;
      const zLo = centerZ - STAND.rowDepth / 2 + 0.04;
      const zHi = centerZ + STAND.rowDepth / 2 - 0.04;
      for (let s = 0; s < STAND.endSegments.length; s++) {
        const [x0, x1] = STAND.endSegments[s];
        const segTag = `${endName}看台·第${j + 1}排·段${s + 1}`;
        list.push(
          box(
            `STAND-${sz > 0 ? 'P' : 'M'}-R${j + 1}-TIER-${s + 1}`,
            `${segTag}·台阶`,
            'stand',
            { x: x0, y: 0, z: Math.min(zLo, zHi) },
            { x: x1, y: baseY + 0.06, z: Math.max(zLo, zHi) },
          ),
        );
        list.push(
          box(
            `STAND-${sz > 0 ? 'P' : 'M'}-R${j + 1}-CROWD-${s + 1}`,
            `${segTag}·观众`,
            'stand',
            { x: x0 + 0.05, y: baseY + STAND.crowdYOffsetLow, z: Math.min(zLo + 0.03, zHi - 0.03) },
            { x: x1 - 0.05, y: baseY + STAND.crowdYOffsetHigh, z: Math.max(zLo + 0.03, zHi - 0.03) },
          ),
        );
      }
    }
  }

  // ---------- LED 广告板 ----------
  for (const sx of [1, -1] as const) {
    const cx = sx * AD_BOARD.sideX;
    list.push(
      box(
        `AD-SIDE-${sx > 0 ? 'E' : 'W'}`,
        `${sx === 1 ? '东侧' : '西侧'}边线广告板`,
        'adboard',
        { x: cx - AD_BOARD.thickness / 2, y: AD_BOARD.y0, z: AD_BOARD.zMin },
        { x: cx + AD_BOARD.thickness / 2, y: AD_BOARD.y1, z: AD_BOARD.zMax },
      ),
    );
  }
  for (const sz of [1, -1] as const) {
    const cz = sz * AD_BOARD.endZ;
    list.push(
      box(
        `AD-END-${sz > 0 ? 'P' : 'M'}`,
        `${sz === 1 ? '东端' : '西端'}底线广告板`,
        'adboard',
        { x: -AD_BOARD.endXHalf, y: AD_BOARD.y0, z: cz - AD_BOARD.thickness / 2 },
        { x: AD_BOARD.endXHalf, y: AD_BOARD.endY1, z: cz + AD_BOARD.thickness / 2 },
      ),
    );
  }

  // ---------- 中央吊斗大屏 ----------
  list.push(
    box(
      'SCREEN-CENTER',
      '中央吊斗大屏',
      'screen',
      {
        x: SCREEN.center.x - SCREEN.halfX,
        y: SCREEN.center.y - SCREEN.halfY,
        z: SCREEN.center.z - SCREEN.halfZ,
      },
      {
        x: SCREEN.center.x + SCREEN.halfX,
        y: SCREEN.center.y + SCREEN.halfY,
        z: SCREEN.center.z + SCREEN.halfZ,
      },
    ),
  );

  return list;
}

let _cache: Occluder[] | null = null;
/** 进程内缓存的遮挡体表（分析与场景共用） */
export function getOccluders(): Occluder[] {
  if (!_cache) _cache = buildOccluders();
  return _cache;
}

/** 遮挡体序号 -> 遮挡体（与 Worker 结果中的 blocker 索引对应，1-based） */
export function occluderByIndex(index1based: number): Occluder | null {
  const occ = getOccluders();
  return index1based >= 1 && index1based <= occ.length ? occ[index1based - 1] : null;
}

/** 场馆分层（用于页面图层开关与场景可见性） */
export const VENUE_LAYERS = [
  { id: 'court', name: '比赛场地', desc: '28×15m 标准球场与标线' },
  { id: 'stands', name: '看台与观众', desc: '两侧 12 排 + 两端 6 排阶梯看台' },
  { id: 'baskets', name: '篮架', desc: '背板 / 悬臂 / 立柱 / 底座护垫 ×2' },
  { id: 'screen', name: '中央大屏', desc: '四面吊斗 LED 大屏' },
  { id: 'ads', name: '广告板', desc: '边线 + 底线 LED 广告板' },
  { id: 'lights', name: '灯光马道', desc: '球馆顶灯与灯光桁架' },
] as const;

export type VenueLayerId = (typeof VENUE_LAYERS)[number]['id'];
