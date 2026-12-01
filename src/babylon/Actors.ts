// 比赛回放演员：10 名球员（队伍配色 + 号码姓名标签 + 遮挡标记）与篮球
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { makeLabelTexture } from './textures';
import type { TrackingData, VisCode } from '../core/types';

export const TEAM_COLOR: Record<'A' | 'B', string> = {
  A: '#e5484d',
  B: '#4f9dff',
};

export interface PlayerActor {
  id: string;
  root: TransformNode;
  body: Mesh;
  head: Mesh;
  label: Mesh;
  marker: Mesh;
  markerMat: StandardMaterial;
}

export interface ActorHandles {
  root: TransformNode;
  players: Map<string, PlayerActor>;
  ball: Mesh;
  update: (timeSec: number) => void;
  updateMarks: (codes: Map<string, VisCode>) => void;
}

function sample(arr: Float32Array, timeSec: number, fps: number): number {
  const f = timeSec * fps;
  const i0 = Math.max(0, Math.min(arr.length - 1, Math.floor(f)));
  const i1 = Math.min(arr.length - 1, i0 + 1);
  const u = Math.max(0, Math.min(1, f - Math.floor(f)));
  return arr[i0] + (arr[i1] - arr[i0]) * u;
}

export function buildActors(scene: Scene, tracking: TrackingData): ActorHandles {
  const root = new TransformNode('actors-root', scene);
  const players = new Map<string, PlayerActor>();

  const skinMat = new StandardMaterial('mat-skin', scene);
  skinMat.diffuseColor = new Color3(0.86, 0.66, 0.5);
  skinMat.specularColor = new Color3(0.1, 0.08, 0.06);

  for (const p of tracking.players) {
    const colorHex = TEAM_COLOR[p.team];
    const teamColor = Color3.FromHexString(colorHex);

    const pRoot = new TransformNode(`actor-${p.id}`, scene);
    pRoot.parent = root;

    const jerseyMat = new StandardMaterial(`mat-jersey-${p.id}`, scene);
    jerseyMat.diffuseColor = teamColor;
    jerseyMat.specularColor = new Color3(0.15, 0.15, 0.18);

    // 躯干（球衣）
    const body = MeshBuilder.CreateCylinder(`body-${p.id}`, { height: 1.18, diameterTop: 0.46, diameterBottom: 0.38, tessellation: 12 }, scene);
    body.position.y = 0.98;
    body.material = jerseyMat;
    body.parent = pRoot;
    // 短裤
    const shorts = MeshBuilder.CreateCylinder(`shorts-${p.id}`, { height: 0.42, diameter: 0.42, tessellation: 12 }, scene);
    shorts.position.y = 0.42;
    shorts.material = new StandardMaterial(`mat-shorts-${p.id}`, scene);
    (shorts.material as StandardMaterial).diffuseColor = new Color3(0.08, 0.09, 0.14);
    shorts.parent = pRoot;
    // 头
    const head = MeshBuilder.CreateSphere(`head-${p.id}`, { diameter: 0.26, segments: 12 }, scene);
    head.position.y = 1.72;
    head.material = skinMat;
    head.parent = pRoot;

    // 号码 + 姓名标签（仅编辑器相机图层可见，避免进入转播画面）
    const labelTex = makeLabelTexture(scene, `#${p.jersey} ${p.name}`, p.role, colorHex, 320, 110);
    const labelMat = new StandardMaterial(`mat-label-${p.id}`, scene);
    labelMat.diffuseTexture = labelTex;
    labelMat.useAlphaFromDiffuseTexture = true;
    labelMat.diffuseColor = new Color3(1, 1, 1);
    labelMat.disableLighting = true;
    const label = MeshBuilder.CreatePlane(`label-${p.id}`, { width: 1.35, height: 0.46 }, scene);
    label.position.y = 2.28;
    label.material = labelMat;
    label.billboardMode = Mesh.BILLBOARDMODE_ALL;
    label.parent = pRoot;
    label.layerMask = 0x2; // 仅编辑器相机（layerMask=全掩码，可看到 bit1）—— rig 相机屏蔽 bit1
    labelMat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;

    // 遮挡警示标记（编辑器用）
    const markerMat = new StandardMaterial(`mat-marker-${p.id}`, scene);
    markerMat.emissiveColor = new Color3(1, 0.12, 0.1);
    markerMat.disableLighting = true;
    const marker = MeshBuilder.CreateSphere(`marker-${p.id}`, { diameter: 0.22, segments: 10 }, scene);
    marker.position.y = 2.62;
    marker.material = markerMat;
    marker.parent = pRoot;
    marker.isVisible = false;
    marker.layerMask = 0x2;

    players.set(p.id, { id: p.id, root: pRoot, body, head, label, marker, markerMat });
  }

  // 篮球
  const ballMat = new StandardMaterial('mat-ball', scene);
  ballMat.diffuseColor = new Color3(0.95, 0.45, 0.12);
  ballMat.emissiveColor = new Color3(0.25, 0.1, 0.02);
  const ball = MeshBuilder.CreateSphere('ball', { diameter: 0.24, segments: 14 }, scene);
  ball.material = ballMat;

  const update = (timeSec: number) => {
    for (const p of tracking.players) {
      const actor = players.get(p.id)!;
      const x = sample(p.xs, timeSec, tracking.fps);
      const y = sample(p.ys, timeSec, tracking.fps);
      const z = sample(p.zs, timeSec, tracking.fps);
      actor.root.position.set(x, y, z);
    }
    ball.position.set(
      sample(tracking.ball.xs, timeSec, tracking.fps),
      sample(tracking.ball.ys, timeSec, tracking.fps),
      sample(tracking.ball.zs, timeSec, tracking.fps),
    );
  };

  const updateMarks = (codes: Map<string, VisCode>) => {
    for (const [id, actor] of players) {
      const code = codes.get(id);
      if (code === 2 || code === 3) {
        actor.marker.isVisible = true;
        actor.markerMat.emissiveColor = code === 2 ? new Color3(1, 0.1, 0.08) : new Color3(1, 0.55, 0.05);
        const s = 1 + 0.18 * Math.sin(performance.now() / 120);
        actor.marker.scaling.setAll(s);
      } else if (code === 4) {
        actor.marker.isVisible = true;
        actor.markerMat.emissiveColor = new Color3(1, 0.85, 0.2);
        actor.marker.scaling.setAll(0.8);
      } else {
        actor.marker.isVisible = false;
      }
    }
  };

  // 初始定位
  update(0);
  void Vector3;
  return { root, players, ball, update, updateMarks };
}
