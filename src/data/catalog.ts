// 机位库种子数据 + 默认六机位布置方案 + 默认灯光
import type { BodySpec, CameraRig, LightingState, LensSpec } from '../core/types';
import { VENUE_ID } from '../core/venue';

export const DEFAULT_BODIES: BodySpec[] = [
  {
    id: 'BODY-HDC3500',
    name: 'HDC-3500 演播室摄像机',
    brand: 'Sony',
    sensorWidthMm: 9.6, // 2/3 英寸 3CMOS，16:9 成像宽度约 9.6mm
    mount: 'B4',
    weightKg: 4.2,
    supports: ['tripod', 'steadicam', 'jib', 'cable'],
    builtin: true,
  },
  {
    id: 'BODY-UC4000',
    name: 'AK-UC4000 4K 演播室摄像机',
    brand: 'Panasonic',
    sensorWidthMm: 9.6,
    mount: 'B4',
    weightKg: 4.8,
    supports: ['tripod', 'steadicam', 'jib', 'cable'],
    builtin: true,
  },
  {
    id: 'BODY-C70',
    name: 'EOS C70 电影摄影机',
    brand: 'Canon',
    sensorWidthMm: 22.2, // Super 35
    mount: 'RF',
    weightKg: 1.3,
    supports: ['tripod', 'steadicam', 'cable'],
    builtin: true,
  },
  {
    id: 'BODY-URSA',
    name: 'URSA Broadcast G2',
    brand: 'Blackmagic',
    sensorWidthMm: 13.2, // 1 英寸级
    mount: 'B4/EF',
    weightKg: 2.3,
    supports: ['tripod', 'jib', 'cable'],
    builtin: true,
  },
  {
    id: 'BODY-FX6',
    name: 'FX6 全画幅摄影机',
    brand: 'Sony',
    sensorWidthMm: 35.9, // 全画幅 36×24
    mount: 'E',
    weightKg: 1.6,
    supports: ['tripod', 'steadicam'],
    builtin: true,
  },
];

export const DEFAULT_LENSES: LensSpec[] = [
  { id: 'LENS-HJ14', name: 'HJ14ex4.3B 广角变焦镜头', brand: 'Canon', focalMinMm: 4.3, focalMaxMm: 60, mount: 'B4', builtin: true },
  { id: 'LENS-UA22', name: 'UA22x8BERM 长焦变焦镜头', brand: 'Fujinon', focalMinMm: 8, focalMaxMm: 176, mount: 'B4', builtin: true },
  { id: 'LENS-CJ25', name: 'CJ25ex7.6B 超长焦镜头', brand: 'Canon', focalMinMm: 7.6, focalMaxMm: 190, mount: 'B4', builtin: true },
  { id: 'LENS-SEL2470', name: 'FE 24-70mm GM 镜头', brand: 'Sony', focalMinMm: 24, focalMaxMm: 70, mount: 'E', builtin: true },
  { id: 'LENS-RF24105', name: 'RF 24-105mm F4 L 镜头', brand: 'Canon', focalMinMm: 24, focalMaxMm: 105, mount: 'RF', builtin: true },
];

/** 默认六机位方案：覆盖主机全景、索道空中、两端篮后特写、边线斯坦尼康、看台角落摇臂 */
export const DEFAULT_RIGS: CameraRig[] = [
  {
    id: 'RIG-CAM01',
    code: 'CAM-01',
    name: '主机·中场全景',
    purpose: '主机位：西侧看台顶层高位，广角覆盖全场，用于开赛/比分画面与全场攻防',
    bodyId: 'BODY-HDC3500',
    lensId: 'LENS-HJ14',
    support: 'tripod',
    position: { x: -19.8, y: 8.4, z: 0 },
    target: { x: 0, y: 1.2, z: 0 },
    focalMm: 5.2,
    enabled: true,
    color: '#4f9dff',
  },
  {
    id: 'RIG-CAM02',
    code: 'CAM-02',
    name: '索道·空中俯拍',
    purpose: '索道机位：球馆上空索道，俯瞰战术跑位与阵型，可沿索道移动',
    bodyId: 'BODY-C70',
    lensId: 'LENS-RF24105',
    support: 'cable',
    position: { x: 5.5, y: 12.0, z: 6.0 },
    target: { x: 0, y: 0.6, z: 0 },
    focalMm: 24,
    enabled: true,
    color: '#38e1c6',
  },
  {
    id: 'RIG-CAM03',
    code: 'CAM-03',
    name: '东端篮后特写',
    purpose: '篮后机位（+Z 端）：长焦拍篮下对抗、上篮与篮板；需重点检查篮架立柱遮挡',
    bodyId: 'BODY-HDC3500',
    lensId: 'LENS-CJ25',
    support: 'tripod',
    position: { x: 0, y: 5.2, z: 17.3 },
    target: { x: 0, y: 1.6, z: 12.6 },
    focalMm: 18,
    enabled: true,
    color: '#ff5d5d',
  },
  {
    id: 'RIG-CAM04',
    code: 'CAM-04',
    name: '西端篮后特写',
    purpose: '篮后机位（-Z 端）：长焦拍另一端篮下；与 CAM-03 对称布置',
    bodyId: 'BODY-UC4000',
    lensId: 'LENS-UA22',
    support: 'tripod',
    position: { x: 0, y: 5.0, z: -17.2 },
    target: { x: 0, y: 1.6, z: -12.6 },
    focalMm: 18,
    enabled: true,
    color: '#ffb020',
  },
  {
    id: 'RIG-CAM05',
    code: 'CAM-05',
    name: '东侧边线·斯坦尼康',
    purpose: '场边流动机位：斯坦尼康沿边线跟拍突破、庆祝与教练席反应',
    bodyId: 'BODY-FX6',
    lensId: 'LENS-SEL2470',
    support: 'steadicam',
    position: { x: 8.2, y: 1.7, z: -3.5 },
    target: { x: -1.5, y: 1.2, z: -1.5 },
    focalMm: 28,
    enabled: true,
    color: '#b07cff',
  },
  {
    id: 'RIG-CAM06',
    code: 'CAM-06',
    name: '东侧看台角落·摇臂',
    purpose: '看台角落摇臂机位：拍东侧底角与边路；候选位，需检查前排观众遮挡',
    bodyId: 'BODY-URSA',
    lensId: 'LENS-UA22',
    support: 'jib',
    position: { x: 13.9, y: 3.6, z: -10.0 },
    target: { x: 7.0, y: 1.3, z: -10.0 },
    focalMm: 28,
    enabled: true,
    color: '#7be36b',
  },
];

export const DEFAULT_LIGHTING: LightingState = {
  lightsOn: true,
  arenaIntensity: 1.0,
  screenPower: 0.85,
  screenColor: '#3aa0ff',
  screenContent: 'score',
  reflection: true,
};

export const DEFAULT_PLAN_NAME = '滨江馆 · 联赛转播默认六机位方案';

export function defaultPlanRecord(now = Date.now()): {
  id: string;
  name: string;
  description: string;
  venueId: string;
  createdAt: number;
  updatedAt: number;
  rigs: CameraRig[];
  lighting: LightingState;
} {
  return {
    id: 'PLAN-DEFAULT-01',
    name: DEFAULT_PLAN_NAME,
    description:
      '系统内置测试方案：6 个机位覆盖全场全景、空中俯拍、两端篮后特写、边线流动与看台角落。跟踪数据中编排了 3 段遮挡验证回合。',
    venueId: VENUE_ID,
    createdAt: now,
    updatedAt: now,
    rigs: structuredClone(DEFAULT_RIGS),
    lighting: { ...DEFAULT_LIGHTING },
  };
}

/** 机位配色盘（新增机位时轮换） */
export const RIG_COLORS = ['#4f9dff', '#38e1c6', '#ff5d5d', '#ffb020', '#b07cff', '#7be36b', '#ff7ac6', '#9db4ff'];

export function findBody(bodies: BodySpec[], id: string): BodySpec | undefined {
  return bodies.find((b) => b.id === id);
}
export function findLens(lenses: LensSpec[], id: string): LensSpec | undefined {
  return lenses.find((l) => l.id === id);
}
