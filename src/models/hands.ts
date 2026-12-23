import type { Material } from 'three';
import { Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import type { HandsModel } from './types';
import handsSource from './hands.obj?raw';

export const LEFT_PALM_CENTER = new Vector3(-0.039, 0.039, 0);
export const LEFT_WRIST_FROM_PALM = new Vector3(-0.016, -0.059, 0.07);
export const LEFT_FOREARM_LENGTH = 0.2;
export const LEFT_UPPER_ARM_LENGTH = 0.72;
export const LEFT_CUP_ANGLE = 0.55;

export function createHands(): HandsModel {
  const glove = new MeshStandardMaterial({ color: 0x2f3530, roughness: 0.92 });
  const pad = new MeshStandardMaterial({ color: 0x1c201d, roughness: 0.85 });
  const sleeve = new MeshStandardMaterial({ color: 0x3f463c, roughness: 0.95 });
  const materials = [glove, pad, sleeve];
  const geometries: Mesh['geometry'][] = [];

  const source = new OBJLoader().parse(handsSource);
  const meshes = new Map<string, Mesh>();
  const sourceMaterials = new Set<Material>();
  source.traverse((node) => {
    if (!(node as Mesh).isMesh) return;
    const mesh = node as Mesh;
    meshes.set(mesh.name, mesh);
    if (Array.isArray(mesh.material)) {
      for (const material of mesh.material) sourceMaterials.add(material);
    } else if (mesh.material) {
      sourceMaterials.add(mesh.material);
    }
  });

  const pickMaterial = (name: string): MeshStandardMaterial => {
    if (name.includes('pad') || name === 'right_knuckle') return pad;
    if (
      name.includes('forearm') ||
      name.includes('upper_arm') ||
      name.includes('elbow') ||
      name.includes('wrist_joint') ||
      name.includes('cuff')
    ) {
      return sleeve;
    }
    return glove;
  };

  const part = (name: string): Mesh => {
    const mesh = meshes.get(name);
    if (!mesh) throw new Error(`hands.obj sem a peça ${name}`);
    mesh.removeFromParent();
    mesh.material = pickMaterial(name);
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.scale.set(1, 1, 1);
    mesh.frustumCulled = false;
    geometries.push(mesh.geometry);
    return mesh;
  };

  const group = new Group();

  const left = new Group();
  left.add(part('left_palm'));
  const leftFingers: Group[] = [];
  const fingerZs = [-0.037, -0.012, 0.013, 0.038];
  fingerZs.forEach((z, i) => {
    const scale = i === 0 ? 0.94 : i === 3 ? 0.9 : 1;
    const base = new Group();
    base.position.set(-0.02, -0.007, z);
    base.add(part(`leftFingerBase${i}`));
    const middle = new Group();
    middle.position.set(0.0635, 0.0005, 0);
    middle.add(part(`leftFingerMid${i}`));
    const middleLength = 0.04 * scale + 0.0065;
    const tip = new Group();
    tip.position.set(0, middleLength, 0);
    tip.add(part(`leftFingerTip${i}`));
    middle.add(tip);
    base.add(middle);
    left.add(base);
    leftFingers.push(middle);
  });
  const leftThumb = new Group();
  leftThumb.position.set(-0.034, 0.08, 0.035);
  leftThumb.add(part('left_thumb'));
  left.add(leftThumb);

  const leftForearm = new Group();
  leftForearm.add(part('left_forearm'), part('left_elbow'));
  const leftUpperArm = new Group();
  leftUpperArm.add(part('left_upper_arm'));
  const leftWristJoint = part('left_wrist_joint');
  group.add(leftForearm, leftUpperArm, leftWristJoint, left);

  const right = new Group();
  right.add(
    part('right_palm'),
    part('right_finger0'),
    part('right_finger1'),
    part('right_finger2'),
    part('right_thumb'),
  );
  const rightIndex = new Group();
  rightIndex.position.set(0.001, 0.055, -0.032);
  rightIndex.add(part('right_index'));
  right.add(rightIndex);
  const rightForearm = new Group();
  rightForearm.position.set(0.01, -0.05, 0.055);
  rightForearm.add(part('right_forearm'));
  right.add(rightForearm);
  group.add(right);

  for (const material of sourceMaterials) material.dispose();

  return {
    group,
    left,
    right,
    rightIndex,
    leftFingers,
    leftThumb,
    leftForearm,
    leftUpperArm,
    leftWristJoint,
    rightForearm,
    dispose(): void {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
