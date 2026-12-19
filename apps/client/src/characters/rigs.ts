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
  /**
   * Where the clips come from when the model has none of its own: another GLB on a skeleton
   * with the same bone names, bound in the same pose. Its clips are retargeted onto this model
   * at load (`retargetClip`).
   */
  animations?: {
    asset: string;
    /** Hip bone name in both skeletons. */
    hip: string;
    /** The source's standing clip: hip motion is measured from its first frame. */
    rest: string;
    /** Clips played in place (the sim moves the character), e.g. a jump with its own lift. */
    inPlace?: readonly string[];
  };
  /** How this rig shows a player's appearance. */
  appearance: RigAppearance;
}

const CROUCH: PoseOffset = {
  lower: { Hips: 0.34 },
  bend: {
    'UpperLeg.L': { x: -0.6, y: 0, z: 0 },
    'UpperLeg.R': { x: -0.6, y: 0, z: 0 },
    'LowerLeg.L': { x: 1.2, y: 0, z: 0 },
    'LowerLeg.R': { x: 1.2, y: 0, z: 0 },
    Abdomen: { x: 0.25, y: 0, z: 0 },
  },
};

/**
 * CC0 placeholder (see ASSETS.md): a human-proportioned Quaternius "Modular Men" body in plain
 * clothes (T-shirt, jeans, trainers). It has no clips of its own, so Idle, Walk, Run and Jump
 * come from a Quaternius "Ultimate Animated Character Pack" rig (same bone names, both bound in
 * a T-pose) and are retargeted at load. Crouching is a pose layered on the clips; falling holds
 * a frame of the jump. No face morphs or modular parts yet.
 */
export const PLACEHOLDER_RIG: CharacterRig = {
  asset: 'models/player-placeholder',
  // 1.86 units to the crown of the hair → 1.8 m.
  scale: 0.968,
  facing: Math.PI,
  clips: {
    idle: { clip: 'Idle' },
    walk: { clip: 'Walk' },
    run: { clip: 'Run' },
    sprint: { clip: 'Run', rate: 1.25 },
    crouchIdle: { clip: 'Idle', pose: CROUCH },
    crouchWalk: { clip: 'Walk', pose: CROUCH },
    jump: { clip: 'Jump', once: true },
    fall: { clip: 'Jump', holdAt: 0.55 },
  },
  animations: { asset: 'models/player-animations', hip: 'Hips', rest: 'Idle', inPlace: ['Jump'] },
  // Skin, hair and clothing take the appearance colours; height and build scale the model.
  appearance: {
    baseHeight: 1.8,
    girth: { SLIGHT: 0.9, AVERAGE: 1, STURDY: 1.08, HEAVY: 1.18 },
    // The source exports every material at roughness 0.27, metalness 0.4 (shiny plastic).
    surface: { roughness: 0.9, metalness: 0 },
    materials: {
      Skin: 'skin',
      Skin_Darker: 'skin',
      Hair: 'hair',
      Eyebrows: 'hair',
      LightBrown: 'primary',
      LightBlue: 'secondary',
      Red_Dark: 'accent',
    },
    faces: [],
  },
};
