// 场馆 Babylon 场景构建：几何全部来自 core/venue.ts（与 Worker 遮挡体同源）
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { GroundMesh } from '@babylonjs/core/Meshes/groundMesh';
import type { Scene } from '@babylonjs/core/scene';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { SpotLight } from '@babylonjs/core/Lights/spotLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { drawAdCanvas, drawCourtCanvas, drawCrowdCanvas, drawScreenCanvas, textureFromCanvas } from './textures';
import { getOccluders, SCREEN, STAND, type VenueLayerId } from '../core/venue';
import type { LightingState } from '../core/types';

export interface AdTexHandle {
  tex: DynamicTexture;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  phase: number;
  accent: string;
}

export interface VenueHandles {
  layerGroups: Record<VenueLayerId, TransformNode>;
  courtMesh: GroundMesh;
  screenTex: DynamicTexture;
  screenCtx: CanvasRenderingContext2D;
  screenMat: StandardMaterial;
  screenLight: PointLight;
  adHandles: AdTexHandle[];
  hemi: HemisphericLight;
  arenaPoints: PointLight[];
  spot: SpotLight;
  shadowGen: ShadowGenerator | null;
  shadowCasters: Mesh[];
  addShadowCaster: (m: Mesh) => void;
  reflectionLight: PointLight;
  highlightBox: Mesh;
  highlightCyl: Mesh;
  applyLighting: (l: LightingState) => void;
  updateScreen: (l: LightingState, clockSec: number, tick: number) => void;
  updateAds: (offset: number) => void;
  setLayerVisible: (id: VenueLayerId, on: boolean) => void;
  showHighlight: (occluderId: string | null, pulse: number) => void;
  setShadows: (on: boolean) => void;
}

function hexToColor3(hex: string): Color3 {
  return Color3.FromHexString(hex);
}

export function buildVenue(scene: Scene): VenueHandles {
  scene.clearColor = new Color4(0.016, 0.024, 0.043, 1);
  scene.ambientColor = new Color3(0.18, 0.2, 0.26);

  const layerGroups = {} as Record<VenueLayerId, TransformNode>;
  (['court', 'stands', 'baskets', 'screen', 'ads', 'lights'] as VenueLayerId[]).forEach((id) => {
    layerGroups[id] = new TransformNode(`layer-${id}`, scene);
  });

  // ---------------- 材质 ----------------
  const matDark = new StandardMaterial('mat-dark', scene);
  matDark.diffuseColor = new Color3(0.09, 0.11, 0.16);
  matDark.specularColor = new Color3(0.05, 0.05, 0.06);

  const matFloorOuter = new StandardMaterial('mat-floor-outer', scene);
  matFloorOuter.diffuseColor = new Color3(0.16, 0.18, 0.23);
  matFloorOuter.specularColor = new Color3(0.25, 0.27, 0.32);
  matFloorOuter.specularPower = 48;

  const matMetal = new StandardMaterial('mat-metal', scene);
  matMetal.diffuseColor = new Color3(0.32, 0.35, 0.42);
  matMetal.specularColor = new Color3(0.6, 0.65, 0.75);
  matMetal.specularPower = 64;

  const matWhite = new StandardMaterial('mat-white', scene);
  matWhite.diffuseColor = new Color3(0.92, 0.94, 0.98);
  matWhite.emissiveColor = new Color3(0.25, 0.26, 0.3);

  const matOrange = new StandardMaterial('mat-rim', scene);
  matOrange.diffuseColor = new Color3(1.0, 0.42, 0.05);
  matOrange.emissiveColor = new Color3(0.55, 0.18, 0.01);

  const matGlass = new StandardMaterial('mat-glass', scene);
  matGlass.diffuseColor = new Color3(0.72, 0.9, 1.0);
  matGlass.alpha = 0.26;
  matGlass.specularColor = new Color3(1, 1, 1);
  matGlass.specularPower = 128;
  matGlass.backFaceCulling = false;

  const matNet = new StandardMaterial('mat-net', scene);
  matNet.diffuseColor = new Color3(0.95, 0.95, 0.95);
  matNet.wireframe = true;
  matNet.alpha = 0.7;
  matNet.backFaceCulling = false;

  const matPadBlue = new StandardMaterial('mat-pad-blue', scene);
  matPadBlue.diffuseColor = new Color3(0.11, 0.22, 0.55);
  matPadBlue.specularColor = new Color3(0.1, 0.12, 0.2);

  const matSeat = new StandardMaterial('mat-seat', scene);
  matSeat.diffuseColor = new Color3(0.13, 0.18, 0.32);
  matSeat.specularColor = new Color3(0.08, 0.09, 0.12);

  // ---------------- 场地 ----------------
  const outerFloor = MeshBuilder.CreateGround('outer-floor', { width: 46, height: 42 }, scene);
  outerFloor.position.y = -0.02;
  outerFloor.material = matFloorOuter;
  outerFloor.parent = layerGroups.court;
  outerFloor.receiveShadows = true;

  const courtCanvas = drawCourtCanvas();
  const courtTex = textureFromCanvas(scene, courtCanvas, 'court-texture');
  const matCourt = new StandardMaterial('mat-court', scene);
  matCourt.diffuseTexture = courtTex;
  matCourt.specularColor = new Color3(0.18, 0.16, 0.13);
  matCourt.specularPower = 32;
  const courtMesh = MeshBuilder.CreateGround('court', { width: 15, height: 28 }, scene);
  courtMesh.position.y = 0.005;
  courtMesh.material = matCourt;
  courtMesh.parent = layerGroups.court;
  courtMesh.receiveShadows = true;

  // 大屏反光：球场中央上方一盏与大屏同色的反弹点光，模拟大屏光在地板/球员上的彩色反射
  const reflectionLight = new PointLight('screen-reflection-light', new Vector3(0, 2.4, 0), scene);
  reflectionLight.diffuse = hexToColor3('#3aa0ff');
  reflectionLight.intensity = 0.9;
  reflectionLight.range = 17;

  // ---------------- 看台（直接按遮挡体几何生成，保证同源） ----------------
  const crowdCanvas = drawCrowdCanvas(20261202);
  const crowdTex = textureFromCanvas(scene, crowdCanvas, 'crowd-texture');
  crowdTex.wrapU = Texture.WRAP_ADDRESSMODE;
  crowdTex.wrapV = Texture.WRAP_ADDRESSMODE;
  crowdTex.uScale = 8;
  crowdTex.vScale = 2;
  const matCrowd = new StandardMaterial('mat-crowd', scene);
  matCrowd.diffuseTexture = crowdTex;
  matCrowd.specularColor = new Color3(0.02, 0.02, 0.03);
  matCrowd.emissiveColor = new Color3(0.12, 0.13, 0.18); // 让观众在灯光下可见

  const occluders = getOccluders();
  const tierMeshes: Mesh[] = [];
  const crowdMeshes: Mesh[] = [];
  for (const occ of occluders) {
    if (occ.category !== 'stand' || occ.kind !== 'aabb') continue;
    const sx = occ.max.x - occ.min.x;
    const sy = occ.max.y - occ.min.y;
    const sz = occ.max.z - occ.min.z;
    const isCrowd = occ.id.includes('CROWD');
    const m = MeshBuilder.CreateBox(`vis-${occ.id}`, { width: sx, height: sy, depth: sz }, scene);
    m.position.set((occ.min.x + occ.max.x) / 2, (occ.min.y + occ.max.y) / 2, (occ.min.z + occ.max.z) / 2);
    m.material = isCrowd ? matCrowd : matSeat;
    m.parent = layerGroups.stands;
    m.receiveShadows = !isCrowd;
    (isCrowd ? crowdMeshes : tierMeshes).push(m);
  }
  /** 同材质静态网格合并，显著降低六视口下的 draw call */
  const mergeMeshes = (meshes: Mesh[], name: string, parent: TransformNode, receive = true): Mesh | null => {
    if (meshes.length < 2) return null;
    const merged = Mesh.MergeMeshes(meshes, true, false);
    if (merged) {
      merged.name = name;
      merged.parent = parent;
      merged.receiveShadows = receive;
    }
    return merged;
  };
  mergeMeshes(tierMeshes, 'stands-tier-merged', layerGroups.stands, true);
  mergeMeshes(crowdMeshes, 'stands-crowd-merged', layerGroups.stands, false);

  // 馆体围护墙与屋顶
  const wallMeshes: Mesh[] = [];
  const wallDefs: Array<[number, number, number, number, number, number]> = [
    [0, 8, -20.5, 46, 16, 0.6],
    [0, 8, 20.5, 46, 16, 0.6],
    [-22.5, 8, 0, 0.6, 16, 42],
    [22.5, 8, 0, 0.6, 16, 42],
  ];
  for (const [x, y, z, w, h, d] of wallDefs) {
    const wall = MeshBuilder.CreateBox('wall', { width: w, height: h, depth: d }, scene);
    wall.position.set(x, y, z);
    wall.material = matDark;
    wall.parent = layerGroups.stands;
    wallMeshes.push(wall);
  }
  mergeMeshes(wallMeshes, 'arena-walls-merged', layerGroups.stands, false);
  const roof = MeshBuilder.CreateGround('roof', { width: 46, height: 42 }, scene);
  roof.position.y = 16.6;
  roof.material = matDark;
  roof.parent = layerGroups.stands;

  // ---------------- 篮架（两套） ----------------
  const shadowCasters: Mesh[] = [];
  for (const sign of [1, -1] as const) {
    const g = new TransformNode(`basket-${sign}`, scene);
    g.parent = layerGroups.baskets;
    const zBoard = 12.8 * sign;
    const zRim = 12.425 * sign;

    const board = MeshBuilder.CreateBox('backboard', { width: 1.8, height: 1.05, depth: 0.06 }, scene);
    board.position.set(0, 3.425, zBoard);
    board.material = matGlass;
    board.parent = g;
    // 边框
    const frameT = 0.05;
    const frameDefs: Array<[number, number, number, number, number, number]> = [
      [0, 3.95, zBoard, 1.9, frameT, 0.09],
      [0, 2.9, zBoard, 1.9, frameT, 0.09],
      [-0.9, 3.425, zBoard, frameT, 1.1, 0.09],
      [0.9, 3.425, zBoard, frameT, 1.1, 0.09],
    ];
    for (const [x, y, z, w, h, d] of frameDefs) {
      const f = MeshBuilder.CreateBox('board-frame', { width: w, height: h, depth: d }, scene);
      f.position.set(x, y, z);
      f.material = matWhite;
      f.parent = g;
      shadowCasters.push(f);
    }
    // 篮筐目标方框
    const target = MeshBuilder.CreatePlane('board-target', { width: 0.59, height: 0.45 }, scene);
    target.position.set(0, 3.25, zBoard - sign * 0.035);
    if (sign < 0) target.rotation.y = Math.PI;
    target.material = matWhite;
    target.parent = g;

    const rim = MeshBuilder.CreateTorus('rim', { diameter: 0.45, thickness: 0.045, tessellation: 24 }, scene);
    rim.position.set(0, 3.05, zRim);
    rim.rotation.x = Math.PI / 2;
    rim.material = matOrange;
    rim.parent = g;
    shadowCasters.push(rim);

    const net = MeshBuilder.CreateCylinder(
      'net',
      { diameterTop: 0.42, diameterBottom: 0.26, height: 0.46, tessellation: 12 },
      scene,
    );
    net.position.set(0, 2.81, zRim);
    net.material = matNet;
    net.parent = g;

    const pole = MeshBuilder.CreateCylinder('stanchion-pole', { height: 3.72, diameter: 0.34, tessellation: 16 }, scene);
    pole.position.set(0, 1.86, 14.55 * sign);
    pole.material = matPadBlue;
    pole.parent = g;
    shadowCasters.push(pole);

    const arm = MeshBuilder.CreateBox('stanchion-arm', { width: 0.28, height: 0.36, depth: 1.8 }, scene);
    arm.position.set(0, 3.6, 13.7 * sign);
    arm.material = matMetal;
    arm.parent = g;
    shadowCasters.push(arm);

    const base = MeshBuilder.CreateBox('stanchion-base', { width: 2.7, height: 1.03, depth: 1.75 }, scene);
    base.position.set(0, 0.565, 14.175 * sign);
    base.material = matPadBlue;
    base.parent = g;
    shadowCasters.push(base);
    // 底座配色条
    const stripe = MeshBuilder.CreateBox('base-stripe', { width: 2.72, height: 0.18, depth: 1.77 }, scene);
    stripe.position.set(0, 0.85, 14.175 * sign);
    stripe.material = new StandardMaterial(`mat-stripe-${sign}`, scene);
    (stripe.material as StandardMaterial).emissiveColor = sign === 1 ? new Color3(0.2, 0.45, 1) : new Color3(1, 0.35, 0.2);
    stripe.parent = g;
  }

  // ---------------- 中央吊斗大屏 ----------------
  const screenTex = new DynamicTexture('jumbotron-screen', { width: 1024, height: 512 }, scene, false);
  const screenCtx = screenTex.getContext() as unknown as CanvasRenderingContext2D;
  const screenMat = new StandardMaterial('mat-screen', scene);
  screenMat.emissiveTexture = screenTex;
  screenMat.emissiveColor = new Color3(1, 1, 1);
  screenMat.diffuseColor = new Color3(0, 0, 0);
  screenMat.specularColor = new Color3(0, 0, 0);

  const sc = SCREEN.center;
  const edge = 0.12;
  // 框架 12 条边
  const framePositions: Array<[number, number, number, number, number, number]> = [];
  for (const y of [sc.y - SCREEN.halfY, sc.y + SCREEN.halfY]) {
    for (const z of [sc.z - SCREEN.halfZ, sc.z + SCREEN.halfZ]) {
      framePositions.push([sc.x, y, z, SCREEN.halfX * 2 + edge, edge, edge]); // X 向边
    }
  }
  for (const x of [sc.x - SCREEN.halfX, sc.x + SCREEN.halfX]) {
    for (const z of [sc.z - SCREEN.halfZ, sc.z + SCREEN.halfZ]) {
      framePositions.push([x, sc.y, z, edge, SCREEN.halfY * 2 + edge, edge]); // Y 向边
    }
  }
  for (const x of [sc.x - SCREEN.halfX, sc.x + SCREEN.halfX]) {
    for (const y of [sc.y - SCREEN.halfY, sc.y + SCREEN.halfY]) {
      framePositions.push([x, y, sc.z, edge, edge, SCREEN.halfZ * 2 + edge]); // Z 向边
    }
  }
  const screenFrameMeshes: Mesh[] = [];
  for (const [x, y, z, w, h, d] of framePositions) {
    const e = MeshBuilder.CreateBox('screen-frame-edge', { width: w, height: h, depth: d }, scene);
    e.position.set(x, y, z);
    e.material = matMetal;
    e.parent = layerGroups.screen;
    screenFrameMeshes.push(e);
  }
  mergeMeshes(screenFrameMeshes, 'jumbotron-frame-merged', layerGroups.screen, false);
  // 四个侧面屏幕 + 底面屏
  const screenFaces: Array<{ pos: Vector3; rotY: number; w: number; h: number }> = [
    { pos: new Vector3(0, sc.y, sc.z + SCREEN.halfZ + 0.02), rotY: 0, w: SCREEN.halfX * 2, h: SCREEN.halfY * 2 },
    { pos: new Vector3(0, sc.y, sc.z - SCREEN.halfZ - 0.02), rotY: Math.PI, w: SCREEN.halfX * 2, h: SCREEN.halfY * 2 },
    { pos: new Vector3(sc.x + SCREEN.halfX + 0.02, sc.y, 0), rotY: Math.PI / 2, w: SCREEN.halfZ * 2, h: SCREEN.halfY * 2 },
    { pos: new Vector3(sc.x - SCREEN.halfX - 0.02, sc.y, 0), rotY: -Math.PI / 2, w: SCREEN.halfZ * 2, h: SCREEN.halfY * 2 },
  ];
  for (const f of screenFaces) {
    const p = MeshBuilder.CreatePlane('screen-face', { width: f.w, height: f.h }, scene);
    p.position.copyFrom(f.pos);
    p.rotation.y = f.rotY;
    p.material = screenMat;
    p.parent = layerGroups.screen;
  }
  const bottomScreen = MeshBuilder.CreatePlane('screen-bottom', { width: SCREEN.halfX * 2, height: SCREEN.halfZ * 2 }, scene);
  bottomScreen.position.set(0, sc.y - SCREEN.halfY - 0.02, 0);
  bottomScreen.rotation.x = Math.PI / 2;
  bottomScreen.material = screenMat;
  bottomScreen.parent = layerGroups.screen;
  // 吊索
  for (const x of [-SCREEN.halfX + 0.3, SCREEN.halfX - 0.3]) {
    for (const z of [-SCREEN.halfZ + 0.3, SCREEN.halfZ - 0.3]) {
      const cable = MeshBuilder.CreateCylinder('screen-cable', { height: 16.6 - (sc.y + SCREEN.halfY), diameter: 0.03 }, scene);
      cable.position.set(x, (16.6 + sc.y + SCREEN.halfY) / 2, z);
      cable.material = matMetal;
      cable.parent = layerGroups.screen;
    }
  }
  const screenLight = new PointLight('screen-light', new Vector3(0, sc.y, 0), scene);
  screenLight.diffuse = hexToColor3('#3aa0ff');
  screenLight.intensity = 0.9;
  screenLight.range = 26;

  // ---------------- LED 广告板 ----------------
  const adHandles: AdTexHandle[] = [];
  const adDefs: Array<{ id: string; pos: Vector3; size: Vector3; accent: string }> = [
    { id: 'ad-e', pos: new Vector3(7.95, 0.565, 0), size: new Vector3(0.16, 0.97, 27.2), accent: '#4f9dff' },
    { id: 'ad-w', pos: new Vector3(-7.95, 0.565, 0), size: new Vector3(0.16, 0.97, 27.2), accent: '#38e1c6' },
    { id: 'ad-p', pos: new Vector3(0, 0.54, 15.3), size: new Vector3(13, 0.92, 0.16), accent: '#ffb020' },
    { id: 'ad-m', pos: new Vector3(0, 0.54, -15.3), size: new Vector3(13, 0.92, 0.16), accent: '#ff5d5d' },
  ];
  for (const def of adDefs) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    drawAdCanvas(ctx, 1024, 128, 0, def.accent);
    const tex = textureFromCanvas(scene, canvas, `ad-tex-${def.id}`);
    const mat = new StandardMaterial(`mat-ad-${def.id}`, scene);
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(1, 1, 1);
    mat.diffuseColor = new Color3(0, 0, 0);
    const board = MeshBuilder.CreateBox(`ad-board-${def.id}`, { width: def.size.x, height: def.size.y, depth: def.size.z }, scene);
    board.position.copyFrom(def.pos);
    board.material = mat;
    board.parent = layerGroups.ads;
    board.receiveShadows = true;
    adHandles.push({ tex, canvas, ctx, phase: Math.random() * 1000, accent: def.accent });
  }

  // ---------------- 灯光马道与灯具 ----------------
  const trussDefs: Array<[number, number, number, number, number, number]> = [
    [0, 15.2, 8.5, 30, 0.32, 0.32],
    [0, 15.2, -8.5, 30, 0.32, 0.32],
    [5.5, 15.2, 0, 0.32, 0.32, 20],
    [-5.5, 15.2, 0, 0.32, 0.32, 20],
  ];
  const trussMeshes: Mesh[] = [];
  for (const [x, y, z, w, h, d] of trussDefs) {
    const t = MeshBuilder.CreateBox('truss', { width: w, height: h, depth: d }, scene);
    t.position.set(x, y, z);
    t.material = matMetal;
    t.parent = layerGroups.lights;
    trussMeshes.push(t);
  }
  mergeMeshes(trussMeshes, 'light-truss-merged', layerGroups.lights, false);
  const fixturePositions: Vector3[] = [
    new Vector3(-5.5, 14.7, 8.5),
    new Vector3(5.5, 14.7, 8.5),
    new Vector3(-5.5, 14.7, -8.5),
    new Vector3(5.5, 14.7, -8.5),
    new Vector3(0, 14.7, 10),
    new Vector3(0, 14.7, -10),
    new Vector3(-8, 14.7, 0),
    new Vector3(8, 14.7, 0),
  ];
  const matFixture = new StandardMaterial('mat-fixture', scene);
  matFixture.emissiveColor = new Color3(1, 0.96, 0.88);
  matFixture.disableLighting = true;
  for (const p of fixturePositions) {
    const fx = MeshBuilder.CreateBox('light-fixture', { width: 0.55, height: 0.28, depth: 0.55 }, scene);
    fx.position.copyFrom(p);
    fx.material = matFixture;
    fx.parent = layerGroups.lights;
  }

  // ---------------- 实际光源 ----------------
  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.5;
  hemi.diffuse = new Color3(0.78, 0.86, 1.0);
  hemi.groundColor = new Color3(0.13, 0.14, 0.2);

  const arenaPoints: PointLight[] = fixturePositions.slice(0, 6).map((p, i) => {
    const pl = new PointLight(`arena-point-${i}`, new Vector3(p.x, p.y - 0.4, p.z), scene);
    pl.intensity = 0.5;
    pl.range = 34;
    pl.diffuse = new Color3(1.0, 0.97, 0.92);
    return pl;
  });

  const spot = new SpotLight('arena-spot', new Vector3(0, 15.3, 0), new Vector3(0, -1, 0), 1.15, 1.5, scene);
  spot.intensity = 1.15;
  spot.diffuse = new Color3(1.0, 0.95, 0.86);
  let shadowGen: ShadowGenerator | null = null;
  const extraCasters: Mesh[] = [];
  const createShadowGen = (): ShadowGenerator => {
    const sg = new ShadowGenerator(1024, spot);
    sg.usePercentageCloserFiltering = true;
    sg.bias = -0.0005;
    for (const c of shadowCasters) sg.addShadowCaster(c);
    for (const c of extraCasters) sg.addShadowCaster(c);
    return sg;
  };
  shadowGen = createShadowGen();
  const addShadowCaster = (m: Mesh): void => {
    extraCasters.push(m);
    shadowGen?.addShadowCaster(m);
  };

  // ---------------- 遮挡高亮复用网格 ----------------
  const highlightMat = new StandardMaterial('mat-highlight', scene);
  highlightMat.emissiveColor = new Color3(1, 0.15, 0.1);
  highlightMat.diffuseColor = new Color3(1, 0.1, 0.1);
  highlightMat.alpha = 0.35;
  highlightMat.disableLighting = true;
  highlightMat.backFaceCulling = false;
  const highlightBox = MeshBuilder.CreateBox('highlight-box', { size: 1 }, scene);
  highlightBox.material = highlightMat;
  highlightBox.isVisible = false;
  highlightBox.isPickable = false;
  const highlightCyl = MeshBuilder.CreateCylinder('highlight-cyl', { height: 1, diameter: 1, tessellation: 24 }, scene);
  highlightCyl.material = highlightMat;
  highlightCyl.isVisible = false;
  highlightCyl.isPickable = false;

  // ---------------- 行为方法 ----------------
  let currentLighting: LightingState | null = null;
  const applyLighting = (l: LightingState) => {
    currentLighting = l;
    const k = l.lightsOn ? l.arenaIntensity : 0.06;
    hemi.intensity = 0.5 * k + (l.lightsOn ? 0.05 : 0);
    arenaPoints.forEach((p) => (p.intensity = 0.55 * k));
    spot.intensity = 1.15 * k;
    screenLight.intensity = l.screenPower * 1.1;
    screenLight.diffuse = hexToColor3(l.screenColor);
    screenMat.emissiveColor = new Color3(l.screenPower, l.screenPower, l.screenPower);
    reflectionLight.diffuse = hexToColor3(l.screenColor);
    reflectionLight.intensity = l.reflection ? 1.15 * l.screenPower : 0;
    matFixture.emissiveColor = l.lightsOn ? new Color3(1, 0.96, 0.88).scale(l.arenaIntensity) : new Color3(0.15, 0.16, 0.2);
  };

  const updateScreen = (l: LightingState, clockSec: number, tick: number) => {
    drawScreenCanvas(screenCtx, 1024, 512, l, clockSec, tick);
    screenTex.update();
  };

  const updateAds = (offset: number) => {
    for (const h of adHandles) {
      drawAdCanvas(h.ctx, h.canvas.width, h.canvas.height, offset + h.phase, h.accent);
      h.tex.update();
    }
  };

  const setLayerVisible = (id: VenueLayerId, on: boolean) => {
    layerGroups[id].setEnabled(on);
  };

  const showHighlight = (occluderId: string | null, pulse: number) => {
    highlightBox.isVisible = false;
    highlightCyl.isVisible = false;
    if (!occluderId) return;
    const occ = occluders.find((o) => o.id === occluderId);
    if (!occ) return;
    const mat = highlightBox.material as StandardMaterial;
    const p = 0.25 + 0.2 * (0.5 + 0.5 * Math.sin(pulse));
    mat.alpha = p;
    if (occ.kind === 'aabb') {
      highlightBox.isVisible = true;
      highlightBox.scaling.set(occ.max.x - occ.min.x, occ.max.y - occ.min.y, occ.max.z - occ.min.z);
      highlightBox.position.set(
        (occ.min.x + occ.max.x) / 2,
        (occ.min.y + occ.max.y) / 2,
        (occ.min.z + occ.max.z) / 2,
      );
    } else {
      highlightCyl.isVisible = true;
      highlightCyl.scaling.set(occ.radius * 2, occ.y1 - occ.y0, occ.radius * 2);
      highlightCyl.position.set(occ.cx, (occ.y0 + occ.y1) / 2, occ.cz);
    }
  };

  const setShadows = (on: boolean) => {
    if (on) {
      if (!shadowGen) shadowGen = createShadowGen();
    } else {
      shadowGen?.dispose();
      shadowGen = null;
    }
  };

  // 初始绘制一帧大屏/广告
  updateScreen({ lightsOn: true, arenaIntensity: 1, screenPower: 0.85, screenColor: '#3aa0ff', screenContent: 'score', reflection: true }, 0, 0);
  updateAds(0);
  applyLighting({ lightsOn: true, arenaIntensity: 1, screenPower: 0.85, screenColor: '#3aa0ff', screenContent: 'score', reflection: true });

  void STAND;
  return {
    layerGroups,
    courtMesh,
    screenTex,
    screenCtx,
    screenMat,
    screenLight,
    adHandles,
    hemi,
    arenaPoints,
    spot,
    shadowGen,
    shadowCasters,
    addShadowCaster,
    reflectionLight,
    highlightBox,
    highlightCyl,
    applyLighting,
    updateScreen,
    updateAds,
    setLayerVisible,
    showHighlight,
    setShadows,
  };
}
