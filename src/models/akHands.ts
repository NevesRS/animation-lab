import { Group } from 'three';
import { createHands } from './hands';
import { LeftArmRig } from './leftArm';
import { createAkRifle } from './model';
import type { ImportedJointDef, ImportedModel } from '../modelLoader';

export function createAkHandsModel(): ImportedModel {
  const root = new Group();
  root.name = 'root';

  const weaponPivot = new Group();
  weaponPivot.name = 'weapon';
  root.add(weaponPivot);

  const model = createAkRifle();
  const hands = createHands();
  weaponPivot.add(model.group, hands.group);

  hands.right.position.set(0.038, -0.05, 0.14);
  hands.right.rotation.set(0, 0, 0);
  hands.left.position.set(-0.005, 0.016, -0.3);
  hands.left.rotation.set(0, 0, 0);
  hands.rightForearm.rotation.x = 0;
  new LeftArmRig(hands).update(0, 0, 0, 0, 0);

  root.updateMatrixWorld(true);
  hands.left.attach(hands.leftForearm);
  hands.leftForearm.attach(hands.leftUpperArm);
  hands.leftForearm.attach(hands.leftWristJoint);

  const joints: ImportedJointDef[] = [];
  const add = (name: string, label: string, node: ImportedJointDef['node']): void => {
    joints.push({ name, label, node, sourceFile: 'AK + mão (padrão)' });
  };
  add('weapon', 'Arma (pivô)', weaponPivot);
  if (model.magazine) add('magazine', 'Pente', model.magazine);
  if (model.bolt) add('bolt', 'Ferrolho', model.bolt);
  add('leftHand', 'Mão esquerda', hands.left);
  add('rightHand', 'Mão direita', hands.right);
  add('rightIndex', 'Indicador direito', hands.rightIndex);
  hands.leftFingers.forEach((finger, index) => {
    add(`leftFinger${index}`, `Dedo esquerdo ${index + 1}`, finger);
  });
  add('leftThumb', 'Polegar esquerdo', hands.leftThumb);
  add('leftForearm', 'Antebraço esquerdo', hands.leftForearm);
  add('leftUpperArm', 'Braço esquerdo', hands.leftUpperArm);
  add('leftWristJoint', 'Junta do pulso', hands.leftWristJoint);
  add('rightForearm', 'Antebraço direito', hands.rightForearm);

  return {
    root,
    joints,
    files: [
      { name: 'AK47.obj', size: 0, objects: 1 },
      { name: 'hands.obj', size: 0, objects: hands.leftFingers.length + 2 },
    ],
    dispose(): void {
      hands.dispose();
      model.dispose();
    },
  };
}
