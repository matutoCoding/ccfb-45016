// 机位视觉层：每个机位一个 Babylon UniversalCamera（用于预览/六宫格）+
// 场景中的机位模型、支撑方式图标、视锥线框与半透明视锥体积、编号标签。
// 机位标记统一放在 layerMask=bit1，仅编辑轨道相机可见；各转播相机屏蔽该层，
// 保证预览画面里不会出现机位自己的模型/视锥。
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, type LinesMesh } from '@babylonjs/core';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { makeLabelTexture } from './textures';
import { buildBasis, frustumCorners, FRUSTUM_EDGES, anglesFromTarget } from '../core/cameraMath';
import type { BodySpec, CameraRig, LensSpec, SupportType } from '../core/types';

const EDITOR_LAYER_BIT = 0x2;
const RIG_CAM_MASK = 0x0ffffffd; // 屏蔽 bit1（机位标记层）

export interface RigVisual {
  rigId: string;
  camera: UniversalCamera;
  root: TransformNode;
  body: Mesh;
  handle: Mesh;
  targetHandle: Mesh;
  frustumLines: LinesMesh | null;
  frustumVolume: Mesh | null;
  label: Mesh | null;
  labelTex: ReturnType<typeof makeLabelTexture> | null;
  supportParts: Mesh[];
  signature: string;
}

export interface RigLayerHandles {
  rigs: Map<string, RigVisual>;
  sync: (rigs: CameraRig[], bodies: BodySpec[], lenses: LensSpec[]) => void;
  getCamera: (id: string) => UniversalCamera | undefined;
  pickTags: Mesh[];
  dispose: () => void;
}

function tagMesh(m: Mesh, rigId: string, role: 'rig' | 'target'): Mesh {
  m.metadata = { rigId, role };
  m.layerMask = EDITOR_LAYER_BIT;
  return m;
}

function makeSupportIcon(scene: Scene, support: SupportType, color: Color3, root: TransformNode): Mesh[] {
  const parts: Mesh[] = [];
  const metal = new StandardMaterial(`support-metal-${support}-${Math.random().toString(36).slice(2, 6)}`, scene);
  metal.diffuseColor = new Color3(0.55, 0.58, 0.66);
  metal.specularColor = new Color3(0.8, 0.85, 0.95);
  const accent = new StandardMaterial(`support-accent-${support}-${Math.random().toString(36).slice(2, 6)}`, scene);
  accent.emissiveColor = color.scale(0.6);
  accent.disableLighting = true;

  const add = (m: Mesh) => {
    m.parent = root;
    m.layerMask = EDITOR_LAYER_BIT;
    parts.push(m);
    return m;
  };

  if (support === 'tripod') {
    const column = MeshBuilder.CreateCylinder('tripod-col', { height: 0.7, diameter: 0.05, tessellation: 8 }, scene);
    column.position.y = -0.42;
    column.material = metal;
    add(column);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = MeshBuilder.CreateCylinder('tripod-leg', { height: 0.95, diameter: 0.04, tessellation: 6 }, scene);
      leg.position.set(Math.sin(a) * 0.16, -0.85, Math.cos(a) * 0.16);
      leg.rotation.z = Math.sin(a) * 0.28;
      leg.rotation.x = Math.cos(a) * 0.28;
      leg.material = metal;
      add(leg);
    }
    const head = MeshBuilder.CreateBox('tripod-head', { width: 0.18, height: 0.12, depth: 0.18 }, scene);
    head.position.y = -0.08;
    head.material = accent;
    add(head);
  } else if (support === 'steadicam') {
    const post = MeshBuilder.CreateCylinder('steady-post', { height: 0.8, diameter: 0.045, tessellation: 8 }, scene);
    post.position.y = -0.45;
    post.material = metal;
    add(post);
    const ring = MeshBuilder.CreateTorus('steady-ring', { diameter: 0.34, thickness: 0.03, tessellation: 16 }, scene);
    ring.position.y = -0.12;
    ring.material = accent;
    add(ring);
    const vest = MeshBuilder.CreateBox('steady-vest', { width: 0.3, height: 0.5, depth: 0.18 }, scene);
    vest.position.set(0, -1.05, -0.1);
    vest.material = metal;
    add(vest);
  } else if (support === 'jib') {
    // 摇臂：沿相机后方延伸的长臂 + 立柱 + 底座
    const arm = MeshBuilder.CreateBox('jib-arm', { width: 0.09, height: 0.09, depth: 2.6 }, scene);
    arm.position.set(0, -0.12, -1.0);
    arm.material = metal;
    add(arm);
    const counter = MeshBuilder.CreateBox('jib-counter', { width: 0.4, height: 0.4, depth: 0.3 }, scene);
    counter.position.set(0, -0.12, -2.25);
    counter.material = accent;
    add(counter);
    const pole = MeshBuilder.CreateCylinder('jib-pole', { height: 1.7, diameter: 0.07, tessellation: 8 }, scene);
    pole.position.set(0, -1.0, -0.5);
    pole.material = metal;
    add(pole);
    const base = MeshBuilder.CreateBox('jib-base', { width: 0.7, height: 0.25, depth: 0.7 }, scene);
    base.position.set(0, -1.85, -0.5);
    base.material = metal;
    add(base);
  } else {
    // 索道：顶部吊轨 + 两根吊索 + 滑车
    const trolley = MeshBuilder.CreateBox('cable-trolley', { width: 0.5, height: 0.28, depth: 0.42 }, scene);
    trolley.position.y = 0.22;
    trolley.material = accent;
    add(trolley);
    for (const x of [-0.16, 0.16]) {
      const cable = MeshBuilder.CreateCylinder('cable-wire', { height: 3.6, diameter: 0.02, tessellation: 6 }, scene);
      cable.position.set(x, 2.1, 0);
      cable.material = metal;
      add(cable);
    }
    const rail = MeshBuilder.CreateBox('cable-rail', { width: 0.12, height: 0.12, depth: 6 }, scene);
    rail.position.set(0, 3.9, 0);
    rail.material = metal;
    add(rail);
  }
  return parts;
}

function buildFrustumMeshes(scene: Scene, rig: CameraRig, color: Color3): { lines: LinesMesh; volume: Mesh } {
  const basis = buildBasis(rig, 16 / 9);
  const corners = frustumCorners(basis, Math.min(38, Math.max(8, Math.hypot(
    rig.target.x - rig.position.x, rig.target.y - rig.position.y, rig.target.z - rig.position.z,
  ) * 1.6)));

  // 线框：12 条边 × 2 端点
  const linePoints: Vector3[] = [];
  for (const [a, b] of FRUSTUM_EDGES) {
    linePoints.push(new Vector3(corners[a].x, corners[a].y, corners[a].z));
    linePoints.push(new Vector3(corners[b].x, corners[b].y, corners[b].z));
  }
  const lines = MeshBuilder.CreateLines(`frustum-lines-${rig.id}`, { points: linePoints }, scene);
  lines.color = color;
  lines.alpha = 0.55;
  lines.layerMask = EDITOR_LAYER_BIT;

  // 半透明体积：6 个四边形面
  const positions: number[] = [];
  const indices: number[] = [];
  for (const c of corners) positions.push(c.x, c.y, c.z);
  const quads: Array<[number, number, number, number]> = [
    [0, 1, 2, 3], // near
    [4, 7, 6, 5], // far
    [0, 4, 5, 1],
    [1, 5, 6, 2],
    [2, 6, 7, 3],
    [3, 7, 4, 0],
  ];
  for (const [a, b, c, d] of quads) {
    indices.push(a, b, c, a, c, d);
  }
  const volume = new Mesh(`frustum-volume-${rig.id}`, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.applyToMesh(volume);
  const vmat = new StandardMaterial(`frustum-mat-${rig.id}`, scene);
  vmat.emissiveColor = color.scale(0.5);
  vmat.diffuseColor = color;
  vmat.alpha = 0.05;
  vmat.disableLighting = true;
  vmat.backFaceCulling = false;
  volume.material = vmat;
  volume.layerMask = EDITOR_LAYER_BIT;
  volume.isPickable = false;

  return { lines, volume };
}

export function buildRigLayer(scene: Scene, initialRigs: CameraRig[], bodies: BodySpec[], lenses: LensSpec[]): RigLayerHandles {
  const rigs = new Map<string, RigVisual>();
  const pickTags: Mesh[] = [];

  const disposeVisual = (v: RigVisual) => {
    v.camera.dispose();
    v.frustumLines?.dispose();
    v.frustumVolume?.dispose();
    v.label?.dispose();
    v.labelTex?.dispose();
    v.root.dispose();
  };

  const createVisual = (rig: CameraRig): RigVisual => {
    const color = Color3.FromHexString(rig.color);
    const camera = new UniversalCamera(`rig-cam-${rig.id}`, new Vector3(rig.position.x, rig.position.y, rig.position.z), scene);
    camera.layerMask = RIG_CAM_MASK;
    camera.minZ = 0.1;
    camera.maxZ = 120;
    camera.fov = (buildBasis(rig, 16 / 9, bodies.find((b) => b.id === rig.bodyId), lenses.find((l) => l.id === rig.lensId)).vfovDeg * Math.PI) / 180;
    camera.setTarget(new Vector3(rig.target.x, rig.target.y, rig.target.z));

    const root = new TransformNode(`rig-root-${rig.id}`, scene);
    root.position.set(rig.position.x, rig.position.y, rig.position.z);

    const bodyMat = new StandardMaterial(`rig-body-mat-${rig.id}`, scene);
    bodyMat.diffuseColor = new Color3(0.08, 0.1, 0.16);
    bodyMat.specularColor = new Color3(0.5, 0.55, 0.7);
    const body = MeshBuilder.CreateBox(`rig-body-${rig.id}`, { width: 0.46, height: 0.28, depth: 0.3 }, scene);
    body.material = bodyMat;
    body.parent = root;
    tagMesh(body, rig.id, 'rig');
    pickTags.push(body);

    const stripe = MeshBuilder.CreateBox(`rig-stripe-${rig.id}`, { width: 0.48, height: 0.06, depth: 0.32 }, scene);
    stripe.position.y = 0.16;
    const stripeMat = new StandardMaterial(`rig-stripe-mat-${rig.id}`, scene);
    stripeMat.emissiveColor = color;
    stripeMat.disableLighting = true;
    stripe.material = stripeMat;
    stripe.parent = root;
    stripe.layerMask = EDITOR_LAYER_BIT;

    // 镜头筒（朝向 forward）
    const lens = MeshBuilder.CreateCylinder(`rig-lens-${rig.id}`, { height: 0.3, diameter: 0.16, tessellation: 16 }, scene);
    const lensMat = new StandardMaterial(`rig-lens-mat-${rig.id}`, scene);
    lensMat.diffuseColor = new Color3(0.02, 0.02, 0.03);
    lensMat.specularColor = new Color3(1, 1, 1);
    lens.material = lensMat;
    lens.parent = root;
    lens.layerMask = EDITOR_LAYER_BIT;
    const basis0 = buildBasis(rig, 16 / 9, bodies.find((b) => b.id === rig.bodyId), lenses.find((l) => l.id === rig.lensId));
    lens.rotationQuaternion = Quaternion.FromUnitVectorsToRef(new Vector3(0, 1, 0), new Vector3(basis0.forward.x, basis0.forward.y, basis0.forward.z), new Quaternion());
    lens.position.set(basis0.forward.x * 0.24, basis0.forward.y * 0.24, basis0.forward.z * 0.24);

    // 不可见但可拾取的拖拽手柄（略大于机身）
    const handleMat = new StandardMaterial(`rig-handle-mat-${rig.id}`, scene);
    handleMat.alpha = 0;
    handleMat.disableLighting = true;
    const handle = MeshBuilder.CreateSphere(`rig-handle-${rig.id}`, { diameter: 1.1, segments: 10 }, scene);
    handle.material = handleMat;
    handle.parent = root;
    tagMesh(handle, rig.id, 'rig');
    pickTags.push(handle);

    // 指向目标手柄
    const targetHandleMat = new StandardMaterial(`target-handle-mat-${rig.id}`, scene);
    targetHandleMat.emissiveColor = color;
    targetHandleMat.disableLighting = true;
    const targetHandle = MeshBuilder.CreateSphere(`target-handle-${rig.id}`, { diameter: 0.34, segments: 12 }, scene);
    targetHandle.position.set(rig.target.x, rig.target.y, rig.target.z);
    targetHandle.material = targetHandleMat;
    tagMesh(targetHandle, rig.id, 'target');
    pickTags.push(targetHandle);
    // 目标到机位的虚线（用细线）
    const aimLine = MeshBuilder.CreateLines(`aim-line-${rig.id}`, {
      points: [
        new Vector3(rig.position.x, rig.position.y, rig.position.z),
        new Vector3(rig.target.x, rig.target.y, rig.target.z),
      ],
    }, scene);
    aimLine.color = color;
    aimLine.alpha = 0.35;
    aimLine.layerMask = EDITOR_LAYER_BIT;

    const supportParts = makeSupportIcon(scene, rig.support, color, root);

    const labelTex = makeLabelTexture(scene, rig.code, rig.name.slice(0, 10), rig.color, 300, 110);
    const labelMat = new StandardMaterial(`rig-label-mat-${rig.id}`, scene);
    labelMat.diffuseTexture = labelTex;
    labelMat.useAlphaFromDiffuseTexture = true;
    labelMat.diffuseColor = new Color3(1, 1, 1);
    labelMat.disableLighting = true;
    labelMat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
    const label = MeshBuilder.CreatePlane(`rig-label-${rig.id}`, { width: 1.5, height: 0.52 }, scene);
    label.position.y = 1.15;
    label.material = labelMat;
    label.billboardMode = Mesh.BILLBOARDMODE_ALL;
    label.parent = root;
    label.layerMask = EDITOR_LAYER_BIT;

    const { lines, volume } = buildFrustumMeshes(scene, rig, color);

    const v: RigVisual = {
      rigId: rig.id,
      camera,
      root,
      body,
      handle,
      targetHandle,
      frustumLines: lines,
      frustumVolume: volume,
      label,
      labelTex,
      supportParts,
      signature: '',
    };
    v.signature = signatureOf(rig, bodies, lenses);
    // aimLine 挂到 visual 上通过 root? 它是世界坐标 Lines；存到 supportParts 不合适；放入 metadata 追踪
    (v as RigVisual & { aimLine?: LinesMesh }).aimLine = aimLine;
    return v;
  };

  const signatureOf = (rig: CameraRig, bs: BodySpec[], ls: LensSpec[]): string => {
    const b = bs.find((x) => x.id === rig.bodyId);
    const l = ls.find((x) => x.id === rig.lensId);
    const basis = buildBasis(rig, 16 / 9, b, l);
    const ang = anglesFromTarget(rig.position, rig.target);
    return [
      rig.position.x.toFixed(2), rig.position.y.toFixed(2), rig.position.z.toFixed(2),
      rig.target.x.toFixed(2), rig.target.y.toFixed(2), rig.target.z.toFixed(2),
      rig.focalMm.toFixed(1), rig.support, rig.name, rig.code, rig.color,
      b?.sensorWidthMm ?? 9.6, l?.focalMinMm, l?.focalMaxMm,
      basis.vfovDeg.toFixed(2), ang.yawDeg.toFixed(1), ang.pitchDeg.toFixed(1),
    ].join('|');
  };

  const sync = (rigsIn: CameraRig[], bodies: BodySpec[], lenses: LensSpec[]) => {
    const alive = new Set<string>();
    for (const rig of rigsIn) {
      alive.add(rig.id);
      let v = rigs.get(rig.id);
      if (!v) {
        v = createVisual(rig);
        rigs.set(rig.id, v);
      }
      const sig = signatureOf(rig, bodies, lenses);
      if (sig === v.signature) continue;
      v.signature = sig;

      // 相机参数
      const body = bodies.find((b) => b.id === rig.bodyId);
      const lens = lenses.find((l) => l.id === rig.lensId);
      const basis = buildBasis(rig, 16 / 9, body, lens);
      v.camera.position.set(rig.position.x, rig.position.y, rig.position.z);
      v.camera.fov = (basis.vfovDeg * Math.PI) / 180;
      v.camera.setTarget(new Vector3(rig.target.x, rig.target.y, rig.target.z));

      // 标记位置
      v.root.position.set(rig.position.x, rig.position.y, rig.position.z);
      v.targetHandle.position.set(rig.target.x, rig.target.y, rig.target.z);
      // 镜头朝向
      v.body; // noop
      const lensMesh = v.root.getChildMeshes().find((m) => m.name.startsWith('rig-lens-')) as Mesh | undefined;
      if (lensMesh) {
        lensMesh.rotationQuaternion = Quaternion.FromUnitVectorsToRef(
          new Vector3(0, 1, 0),
          new Vector3(basis.forward.x, basis.forward.y, basis.forward.z),
          new Quaternion(),
        );
        lensMesh.position.set(basis.forward.x * 0.24, basis.forward.y * 0.24, basis.forward.z * 0.24);
      }
      // 指向线
      const aimLine = (v as RigVisual & { aimLine?: LinesMesh }).aimLine;
      if (aimLine) {
        aimLine.dispose();
        const nl = MeshBuilder.CreateLines(`aim-line-${rig.id}`, {
          points: [
            new Vector3(rig.position.x, rig.position.y, rig.position.z),
            new Vector3(rig.target.x, rig.target.y, rig.target.z),
          ],
        }, scene);
        nl.color = Color3.FromHexString(rig.color);
        nl.alpha = 0.35;
        nl.layerMask = EDITOR_LAYER_BIT;
        (v as RigVisual & { aimLine?: LinesMesh }).aimLine = nl;
      }
      // 视锥重建
      v.frustumLines?.dispose();
      v.frustumVolume?.dispose();
      const fm = buildFrustumMeshes(scene, rig, Color3.FromHexString(rig.color));
      v.frustumLines = fm.lines;
      v.frustumVolume = fm.volume;
      // 标签（名称可能改）
      v.label?.dispose();
      v.labelTex?.dispose();
      const labelTex = makeLabelTexture(scene, rig.code, rig.name.slice(0, 10), rig.color, 300, 110);
      const labelMat = new StandardMaterial(`rig-label-mat2-${rig.id}-${Date.now()}`, scene);
      labelMat.diffuseTexture = labelTex;
      labelMat.useAlphaFromDiffuseTexture = true;
      labelMat.diffuseColor = new Color3(1, 1, 1);
      labelMat.disableLighting = true;
      labelMat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
      const label = MeshBuilder.CreatePlane(`rig-label-${rig.id}`, { width: 1.5, height: 0.52 }, scene);
      label.position.y = 1.15;
      label.material = labelMat;
      label.billboardMode = Mesh.BILLBOARDMODE_ALL;
      label.parent = v.root;
      label.layerMask = EDITOR_LAYER_BIT;
      v.label = label;
      v.labelTex = labelTex;
    }
    // 移除已删除机位
    for (const [id, v] of [...rigs.entries()]) {
      if (!alive.has(id)) {
        disposeVisual(v);
        rigs.delete(id);
        const idx = pickTags.indexOf(v.body);
        if (idx >= 0) pickTags.splice(idx, 1);
        const hidx = pickTags.indexOf(v.handle);
        if (hidx >= 0) pickTags.splice(hidx, 1);
      }
    }
  };

  // 初始构建
  sync(initialRigs, bodies, lenses);

  return {
    rigs,
    sync,
    getCamera: (id) => rigs.get(id)?.camera,
    pickTags,
    dispose: () => {
      for (const v of rigs.values()) disposeVisual(v);
      rigs.clear();
    },
  };
}
