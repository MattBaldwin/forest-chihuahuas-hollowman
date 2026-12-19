import type { RigAppearance } from './appearance';
import type { LocomotionState } from './locomotion';
import type { PoseOffset } from './crouch-clip';

/** Where a locomotion state's animation comes from in a rig's GLB. */
export interface ClipSource {
  /** Clip name in the GLB. */
  clip: string;
  /** Derive the clip by layering this pose on top (for clips the rig lacks). */
  pose?: PoseOffset;
  /** Play once and hold the last frame (jump), or hold a fixed frame (fall). */
  once?: boolean;
  /** Hold this normalized time (0..1) instead of playing. */
  holdAt?: number;
  /** Extra playback-rate multiplier (e.g. reusing run for sprint). */
  rate?: number;
}

/**
 * A character rig: one GLB with a mesh skinned to a shared skeleton plus its
 * clips. Every player preset and builder variation reuses the same skeleton,
 * so every clip works on every character.
 */
export interface CharacterRig {
  asset: string;
  /** Uniform scale to make the model ~1.8 m tall with feet at y = 0. */
  scale: number;
  /** Yaw (radians) that turns the model to face -Z like the sim's yaw 0. */
  facing: number;
  clips: Readonly<Record<LocomotionState, ClipSource>>;
  /** How this rig shows a player's appearance. */
  appearance: RigAppearance;
}

const CROUCH: PoseOffset = {
  translate: { Body: { x: 0, y: -0.005, z: 0 } },
  rotate: {
    'UpperLeg.L': { x: -0.7, y: 0, z: 0 },
    'UpperLeg.R': { x: -0.7, y: 0, z: 0 },
    'LowerLeg.L': { x: 1.2, y: 0, z: 0 },
    'LowerLeg.R': { x: 1.2, y: 0, z: 0 },
    Abdomen: { x: 0.15, y: 0, z: 0 },
  },
};

/** CC0 placeholder (see ASSETS.md). It has no crouch or fall clips, so those are derived. */
export const PLACEHOLDER_RIG: CharacterRig = {
  asset: 'models/player-placeholder',
  scale: 0.4,
  facing: Math.PI,
  clips: {
    idle: { clip: 'Idle' },
    walk: { clip: 'Walking' },
    run: { clip: 'Running' },
    sprint: { clip: 'Running', rate: 1.25 },
    crouchIdle: { clip: 'Idle', pose: CROUCH },
    crouchWalk: { clip: 'Walking', pose: CROUCH },
    jump: { clip: 'Jump', once: true },
    fall: { clip: 'Jump', holdAt: 0.55 },
  },
  // The robot has no hair or clothing meshes: it shows skin tone (its grey panels), the
  // primary clothing colour (its orange shell), height, build and face (expression morphs).
  appearance: {
    baseHeight: 1.8,
    girth: { SLIGHT: 0.9, AVERAGE: 1, STURDY: 1.08, HEAVY: 1.18 },
    materials: { Grey: 'skin', Main: 'primary', Black: 'secondary' },
    faces: [
      {},
      { Sad: 0.25 },
      { Surprised: 0.3 },
      { Angry: 0.3 },
      { Sad: 0.15, Surprised: 0.2 },
      { Angry: 0.5 },
    ],
  },
};
