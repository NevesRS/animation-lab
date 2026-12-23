import { Vector3 } from 'three';
import { LEFT_FOREARM_LENGTH, LEFT_PALM_CENTER, LEFT_WRIST_FROM_PALM } from './hands';
import type { HandsModel } from './types';

const UP = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const STRAIGHT_DIR = new Vector3(-0.12, -0.28, 0.68).normalize();
const UNDER_TARGET = new Vector3(0.27, -0.27, -0.27);
const RETURN_TARGET = new Vector3(0.05, -0.55, -0.36);
const SHOULDER_TARGET = new Vector3(-0.22, -0.28, 0.35);
const WRIST_LOCAL = new Vector3().addVectors(LEFT_PALM_CENTER, LEFT_WRIST_FROM_PALM);

const wrist = new Vector3();
const wristFixed = new Vector3();
const wristHand = new Vector3();
const palmCenter = new Vector3();
const wristJointPos = new Vector3();
const bridgeDir = new Vector3();
const perpendicular = new Vector3();
const bendTarget = new Vector3();
const lowerDir = new Vector3();
const lowerBentDir = new Vector3();
const elbow = new Vector3();
const upperDir = new Vector3();
const upperBentDir = new Vector3();

export class LeftArmRig {
  private readonly hands: HandsModel;

  constructor(hands: HandsModel) {
    this.hands = hands;
  }

  update(
    armCounter: number,
    bendWeight: number,
    returnWeight = 0,
    wristFollow = 0,
    wristDrop = 0,
  ): void {
    const left = this.hands.left;
    palmCenter.copy(LEFT_PALM_CENTER).applyEuler(left.rotation).add(left.position);
    wristFixed.copy(palmCenter).add(LEFT_WRIST_FROM_PALM);
    wristFixed.y -= 0.045 * wristDrop;
    wristHand.copy(WRIST_LOCAL).applyEuler(left.rotation).add(left.position);
    wrist.lerpVectors(wristFixed, wristHand, wristFollow);
    bridgeDir.copy(wrist).sub(palmCenter).normalize();
    wristJointPos.copy(palmCenter).addScaledVector(bridgeDir, 0.075);
    this.hands.leftWristJoint.position.copy(wristJointPos);
    this.hands.leftWristJoint.quaternion.setFromUnitVectors(UP, bridgeDir);
    lowerDir.copy(STRAIGHT_DIR).applyAxisAngle(X_AXIS, armCounter).normalize();
    if (bendWeight > 0) {
      bendTarget.lerpVectors(UNDER_TARGET, RETURN_TARGET, returnWeight);
      lowerBentDir.copy(bendTarget).sub(wrist).normalize();
      lowerDir.lerp(lowerBentDir, bendWeight).normalize();
    }
    if (wristDrop > 0) lowerDir.lerp(bridgeDir, wristDrop).normalize();
    elbow.copy(wrist).addScaledVector(lowerDir, LEFT_FOREARM_LENGTH);
    const forearm = this.hands.leftForearm;
    forearm.position.copy(wrist);
    forearm.quaternion.setFromUnitVectors(UP, lowerDir);

    upperDir.copy(lowerDir);
    if (bendWeight > 0) {
      upperBentDir.copy(SHOULDER_TARGET).sub(elbow).normalize();
      upperDir.lerp(upperBentDir, bendWeight).normalize();
      if (wristDrop > 0) {
        perpendicular.copy(upperDir).addScaledVector(lowerDir, -upperDir.dot(lowerDir));
        if (perpendicular.lengthSq() > 1e-6) {
          perpendicular.normalize();
          upperDir.lerp(perpendicular, wristDrop).normalize();
        }
      }
    }
    const upperArm = this.hands.leftUpperArm;
    upperArm.position.copy(elbow);
    upperArm.quaternion.setFromUnitVectors(UP, upperDir);
    upperArm.scale.y = 1;
  }
}
