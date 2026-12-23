import type { Group, Object3D } from 'three';

export interface RecoilConfig {
  pitchUpMin: number;
  pitchUpMax: number;
  yawRandom: number;
  recovery: number;
  maxPitch: number;
  maxYaw: number;
  adsMultiplier: number;
}

export interface CasingConfig {
  radius: number;
  length: number;
  maxCount: number;
  lifetime: number;
  gravity: number;
  restitution: number;
  color: number;
  ejectRightMin: number;
  ejectRightMax: number;
  ejectUpMin: number;
  ejectUpMax: number;
  ejectForwardMin: number;
  ejectForwardMax: number;
}

export interface HandPoseConfig {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
}

export interface HandsConfig {
  right: HandPoseConfig;
  left: HandPoseConfig;
  reload: HandPoseConfig;
  charge?: HandPoseConfig;
}

export interface ReloadFeedback {
  progress: number;
  dropping: boolean;
}

export interface HandsModel {
  group: Group;
  left: Group;
  right: Group;
  rightIndex: Group;
  leftFingers: Group[];
  leftThumb: Group;
  leftForearm: Group;
  leftUpperArm: Group;
  leftWristJoint: Object3D;
  rightForearm: Group;
  dispose(): void;
}

export interface WallAvoidConfig {
  startDistance: number;
  fullDistance: number;
  pullback: number;
  lift: number;
  pitchUp: number;
  forearmPitch: number;
  blendSpeed: number;
}

export interface ViewmodelConfig {
  hipPosition: { x: number; y: number; z: number };
  hipRotation: { x: number; y: number; z: number };
  adsPosition: { x: number; y: number; z: number };
  adsSpeed: number;
  adsFov: number;
  adsSensitivityMultiplier: number;
  swayPerPixel: number;
  swayMax: number;
  swaySmoothing: number;
  adsSwayScale: number;
  bobPhasePerMeter: number;
  bobAmplitudeX: number;
  bobAmplitudeY: number;
  bobRoll: number;
  adsBobScale: number;
  recoilImpulse: number;
  recoilRecovery: number;
  recoilKickBack: number;
  recoilKickUp: number;
  adsRecoilScale: number;
  sprintPosition: { x: number; y: number; z: number };
  sprintRotation: { x: number; y: number; z: number };
  sprintBlendSpeed: number;
  sprintBobSpeed: number;
  sprintBobAmplitude: number;
  sprintHideDistance: number;
  inspectPosition: { x: number; y: number; z: number };
  inspectRotation: { x: number; y: number; z: number };
  inspectBlendSpeed: number;
  reloadPosition: { x: number; y: number; z: number };
  reloadRotation: { x: number; y: number; z: number };
  wallAvoid: WallAvoidConfig;
  leanCant: number;
  triggerReleaseSpeed: number;
  muzzleFlashSize: number;
  muzzleFlashDuration: number;
  hands: HandsConfig;
  boltTravel: number;
  boltCycleDuration: number;
}

export interface WeaponModel {
  group: Group;
  bolt?: Group;
  operatingRod?: Group;
  magazine?: Group;
  ejectionPort?: Object3D;
  muzzle?: Object3D;
  attachmentMounts?: Record<string, Object3D>;
  dispose(): void;
}

export type WeaponModelFactory = () => WeaponModel;

export interface WeaponConfig {
  id: string;
  name: string;
  clipSize: number;
  startingSpareClips: number;
  reloadDuration: number;
  dropReloadDuration: number;
  doublePressWindow: number;
  fireInterval: number;
  range: number;
  spreadAngle: number;
  adsSpreadAngle: number;
  showAmmo: boolean;
  recoil: RecoilConfig;
  casing?: CasingConfig;
  viewmodel: ViewmodelConfig;
  model: WeaponModelFactory;
}
