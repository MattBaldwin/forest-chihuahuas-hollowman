import type { BodyFrame, HitLocation } from '@fch/protocol';
import type { SeverablePart } from '@fch/content';
import type { RigAppearance } from './appearance';
import type { CombatClip } from './combat-pose';
import type { LocomotionState } from './locomotion';
import type { PoseOffset } from './crouch-clip';
import type { SurfaceSpec } from './surfaces';
import type { ArmClearanceSpec } from './arm-clearance';
import type { Proportions } from './proportions';
import { GAITS, type GaitSpec } from './gait';

/** Locomotion states a rig may leave out: they play its walk instead (#231). */
export type OptionalLocomotionState = 'strafeLeft' | 'strafeRight' | 'backpedal';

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
  /**
   * A combat clip that leaves the rig's `lowerBody` to locomotion (#231): the feet keep stepping
   * under it (a block held while side-stepping) instead of standing still and sliding.
   */
  upperBody?: boolean;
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
  clips: Readonly<
    Record<Exclude<LocomotionState, OptionalLocomotionState>, ClipSource> &
      Partial<Record<OptionalLocomotionState, ClipSource>>
  >;
  /**
   * Gait cycles authored at load on this rig's own skeleton (`gait.ts`, #231), by clip name.
   * Clip sources may name them like clips in the GLB.
   */
  gaits?: readonly GaitSpec[];
  /** Combat clips (#40), layered over locomotion while a combat action plays. */
  combatClips?: Readonly<Record<CombatClip, ClipSource>>;
  /** Bones an `upperBody` combat clip leaves to locomotion: the hips and legs (#231). */
  lowerBody?: readonly string[];
  /**
   * Bones that root each severable part (#40), as authored. A severed part's bone collapses to
   * nothing (its skinned limb with it) and a severed piece flies off; a part with two sides lists
   * both, and the hit picks one.
   */
  severBones?: Readonly<Record<SeverablePart, readonly string[]>>;
  /** The bone a hit at each location lands on: where blood and sparks come from (#40). */
  hitBones?: Readonly<Record<HitLocation, string>>;
  /**
   * Where the clips come from when the model has none of its own: another GLB on a skeleton
   * with the same bone names, bound in the same pose. Its clips are retargeted onto this model
   * at load (`retargetClip`).
   */
  animations?: {
    asset: string;
    /** Hip bone name in both skeletons. */
    hip: string;
    /**
     * Bones that move with the hip's translation. Where the target skeleton hangs one from
     * elsewhere than the hip (the feminine body's thighs hang from the root), it gets the hip's
     * motion as a track of its own; where it hangs from the hip already, nothing is added.
     */
    withHip?: readonly string[];
    /** The source's standing clip: hip motion is measured from its first frame. */
    rest: string;
    /** Clips played in place (the sim moves the character), e.g. a jump with its own lift. */
    inPlace?: readonly string[];
    /** Clips kept in place horizontally only: a roll keeps its dip, a death its fall (#40). */
    groundedInPlace?: readonly string[];
    /**
     * Clips that leave the feet (a roll, a death fall): fitted at load so the lowest point of the
     * body stays on the ground, and played without foot contact (`body-ground.ts`, #40).
     */
    bodyContact?: readonly string[];
  };
  /** How this rig shows a player's appearance. */
  appearance: RigAppearance;
  /** Foot bones whose soles are kept on the ground (`ground-contact.ts`). */
  feet?: readonly string[];
  /** The body parts the arms are kept out of (`arm-clearance.ts`). */
  armClearance?: ArmClearanceSpec;
  /** Corrections to the skeleton's proportions (`proportions.ts`), applied once at load. */
  proportions?: Proportions;
}

/**
 * Crouching, layered on the standing clips (#198): the hips drop and the torso leans in, and the
 * legs are re-solved with IK so the feet stay planted where the standing clip puts them. The
 * old crouch lowered only the hips and bent the legs by fixed angles; on the feminine skeleton
 * the thighs hang from the root, so the torso folded down while the bent legs lifted the feet a
 * third of a metre off the ground.
 */
/** Upper-arm abduction for `ARMS_CLEAR` (radians). */
const ARM_SPREAD = 0.16;

const CROUCH: PoseOffset = {
  // The pelvis: the hips and the thighs (on the feminine skeleton the thighs hang from the root,
  // not the hips, so they must be lowered with them; on the masculine one they follow anyway).
  lower: { Hips: 0.36, 'UpperLeg.L': 0.36, 'UpperLeg.R': 0.36 },
  bend: {
    // The chest leans over the knees (positive x is forward on this skeleton), so the weight
    // sits over the planted feet.
    Abdomen: { x: 0.42, y: 0, z: 0 },
    // The head comes back up, so the eyes stay on the path ahead.
    Neck: { x: -0.3, y: 0, z: 0 },
    // The arms carried forward over the knees (negative x swings an arm forward), out of the
    // way of the raised thighs.
    'UpperArm.L': { x: -0.5, y: 0, z: 0 },
    'UpperArm.R': { x: -0.5, y: 0, z: 0 },
  },
  // A sneaking step: a smaller arm swing than the walk it comes from.
  swing: { 'UpperArm.L': 0.45, 'UpperArm.R': 0.45, 'LowerArm.L': 0.6, 'LowerArm.R': 0.6 },
  plant: [
    ['UpperLeg.L', 'LowerLeg.L', 'Foot.L'],
    ['UpperLeg.R', 'LowerLeg.R', 'Foot.R'],
  ],
  stride: 0.6,
};

/**
 * The arms carried a little away from the body in every clip (#198). The clips were authored for
 * a slimmer rig: on these bodies the hanging hands sat up to 11 cm inside the hips and the walk's
 * arm swing passed through them. Swinging each upper arm out about the forward axis clears them.
 * Agent's choice, tuned with the pose check in `tests/pose-quality.test.ts`.
 */
const ARMS_CLEAR: PoseOffset = {
  bend: {
    'UpperArm.L': { x: 0, y: 0, z: ARM_SPREAD },
    'UpperArm.R': { x: 0, y: 0, z: -ARM_SPREAD },
  },
};

/** Layer pose offsets: their `bend`s and `rotate`s add up per bone; the first one's other fields win. */
function layered(...offsets: PoseOffset[]): PoseOffset {
  type Euler3 = { x: number; y: number; z: number };
  const sum = (
    a: Readonly<Record<string, Euler3>> = {},
    b: Readonly<Record<string, Euler3>> = {},
  ): Record<string, Euler3> => {
    const out: Record<string, Euler3> = { ...a };
    for (const [bone, e] of Object.entries(b)) {
      const p = out[bone];
      out[bone] = p ? { x: p.x + e.x, y: p.y + e.y, z: p.z + e.z } : e;
    }
    return out;
  };
  return offsets.reduce((a, b) => ({
    ...b,
    ...a,
    bend: sum(a.bend, b.bend),
    rotate: sum(a.rotate, b.rotate),
  }));
}

/**
 * Every locomotion state (same bone names on both bodies). Idle, crouching and the jump use the
 * shared Quaternius clips; walking, jogging, running, side-steps and the backpedal are the gait
 * cycles authored on each body at load (#231), which carry their own arm clearance.
 */
const PLAYER_CLIPS: CharacterRig['clips'] = {
  idle: { clip: 'Idle', pose: ARMS_CLEAR },
  walk: { clip: GAITS.walk.name },
  run: { clip: GAITS.jog.name },
  sprint: { clip: GAITS.run.name },
  strafeLeft: { clip: GAITS.strafeLeft.name },
  strafeRight: { clip: GAITS.strafeRight.name },
  backpedal: { clip: GAITS.backpedal.name },
  crouchIdle: { clip: 'Idle', pose: layered(CROUCH, ARMS_CLEAR) },
  crouchWalk: { clip: 'Walk', pose: layered(CROUCH, ARMS_CLEAR) },
  jump: { clip: 'Jump', once: true },
  fall: { clip: 'Jump', holdAt: 0.55 },
};

const PLAYER_GAITS: readonly GaitSpec[] = Object.values(GAITS);

/**
 * Guard up: both forearms raised in front of the face, the upper arms forward and a little out
 * like `ARMS_CLEAR`, so the forearms stay clear of the chest (layered on Idle, #40). Agent's
 * choice, tuned with the pose check in `tests/pose-quality.test.ts`.
 */
const BLOCK: PoseOffset = {
  bend: {
    'UpperArm.L': { x: -1.3, y: 0, z: ARM_SPREAD },
    'UpperArm.R': { x: -1.3, y: 0, z: -ARM_SPREAD },
    'LowerArm.L': { x: -1.4, y: 0, z: 0 },
    'LowerArm.R': { x: -1.4, y: 0, z: 0 },
    Abdomen: { x: 0.12, y: 0, z: 0 },
  },
};

/**
 * Combat on the same Quaternius pack (#40): fists for light attacks, the sword slash's big swing
 * for heavy ones, its roll, hit reaction and death. Played over locomotion; see `combat-pose.ts`.
 */
const PLAYER_COMBAT_CLIPS: NonNullable<CharacterRig['combatClips']> = {
  attackLight: { clip: 'Punch', once: true },
  attackHeavy: { clip: 'SwordSlash', once: true },
  block: { clip: 'Idle', pose: BLOCK, upperBody: true },
  dodge: { clip: 'Roll', once: true },
  stagger: { clip: 'RecieveHit', once: true },
  defeated: { clip: 'Death', once: true, pose: ARMS_CLEAR },
  flinch: { clip: 'RecieveHit', once: true },
};

const PLAYER_SEVER_BONES: NonNullable<CharacterRig['severBones']> = {
  HEAD: ['Head'],
  ARM: ['UpperArm.L', 'UpperArm.R'],
  LEG: ['LowerLeg.L', 'LowerLeg.R'],
};

const PLAYER_HIT_BONES: NonNullable<CharacterRig['hitBones']> = {
  HEAD: 'Head',
  TORSO: 'Chest',
  LEGS: 'UpperLeg.R',
};

const PLAYER_ANIMATIONS: NonNullable<CharacterRig['animations']> = {
  asset: 'models/player-animations',
  hip: 'Hips',
  // The thighs ride on the pelvis's motion (the hip bob of a walk or run) on either skeleton.
  withHip: ['UpperLeg.L', 'UpperLeg.R'],
  rest: 'Idle',
  inPlace: ['Jump'],
  groundedInPlace: ['Punch', 'SwordSlash', 'Roll', 'RecieveHit', 'Death'],
  bodyContact: ['Roll', 'Death'],
};

const skin: SurfaceSpec = {
  kind: 'skin',
  detail: 'textures/skin-detail',
  tile: 0.08,
  normalScale: 0.35,
  roughness: 0.55,
  roughnessDetail: 0.5,
  albedoDetail: 0.4,
  // LOW keeps the camp within its triangle budget with ten detailed characters on screen.
  lowDetail: 0.5,
};
/** Garment-scale folds over every fabric. */
const folds = { detail: 'textures/cloth-folds-detail', tile: 0.45, normalScale: 0.75 };
const hair: SurfaceSpec = {
  kind: 'hair',
  detail: 'textures/hair-detail',
  normalScale: 0.9,
  roughness: 0.5,
  roughnessDetail: 0.8,
  albedoDetail: 1,
};

/**
 * Surface detail per player material (issue #151; numbers are agent's choice, tuned on the
 * portrait sheet). Tiles are the real size of each scan: cotton jersey 26 cm, denim 10 cm,
 * leather 40 cm (Poly Haven), skin 8 cm.
 */
const PLAYER_SURFACES: Readonly<Record<string, SurfaceSpec>> = {
  Skin: skin,
  Skin_Darker: skin,
  Top: {
    kind: 'cloth',
    detail: 'textures/cotton-jersey-detail',
    macro: folds,
    tile: 0.26,
    normalScale: 1.6,
    roughness: 0.9,
    roughnessDetail: 0.85,
    albedoDetail: 0.9,
  },
  Bottom: {
    kind: 'cloth',
    detail: 'textures/denim-detail',
    macro: folds,
    tile: 0.1,
    normalScale: 1,
    roughness: 0.85,
    roughnessDetail: 0.85,
    albedoDetail: 1,
  },
  Shoes: {
    kind: 'cloth',
    detail: 'textures/leather-detail',
    macro: { ...folds, normalScale: 0.3 },
    tile: 0.4,
    normalScale: 1,
    roughness: 0.6,
    roughnessDetail: 0.9,
    albedoDetail: 0.8,
  },
  // Scalp hair (its mass and sculpted locks) is stylized and painted: smooth shading (no strand
  // normals or roughness streaks), its colour broken up by the build's painted clumps, and a
  // broad, soft sheen that wanders slowly over the hair rather than a sharp, ruled band.
  Hair: {
    ...hair,
    normalScale: 0,
    roughness: 0.72,
    roughnessDetail: 0,
    albedoDetail: 0.3,
    scalp: true,
    lowDetail: 0.5,
    sheen: {
      shift: [0.08, -0.12],
      exponent: [28, 9],
      strength: [0.03, 0.07],
      rim: 0.05,
      wander: 0.12,
    },
  },
  FacialHair: hair,
  FacialHairShell: { ...hair, kind: 'hairShell' },
  Stubble: { ...hair, kind: 'stubble', normalScale: 0.4 },
  // Brow cards (head-sculpt.ts) carry strand coordinates and a feather value: soft, not slabs.
  Eyebrows: { ...hair, kind: 'brow', normalScale: 0.3, albedoDetail: 0.6 },
  Eye: {
    kind: 'eye',
    detail: 'textures/eye',
    normalScale: 0,
    roughness: 0.08,
    roughnessDetail: 0,
    albedoDetail: 0,
  },
};

/**
 * How both player bodies show an appearance. One map for both: the asset pipeline
 * (`tools/optimize-assets/src/compose-players.ts`) gives the bodies the same material names and
 * the same hair and facial-hair meshes, mounted on each body's head bone. So every style works
 * on either body, and nothing here depends on the frame.
 */
const PLAYER_APPEARANCE: RigAppearance = {
  baseHeight: 1.8,
  girth: { SLIGHT: 0.9, AVERAGE: 1, STURDY: 1.08, HEAVY: 1.18 },
  // The sources export every material at roughness 0.27, metalness 0.4 (shiny plastic).
  surface: { roughness: 0.9, metalness: 0 },
  materials: {
    Skin: 'skin',
    Skin_Darker: 'skin',
    Hair: 'hair',
    Eyebrows: 'hair',
    FacialHair: 'facialHair',
    Stubble: 'facialHair',
    FacialHairShell: 'facialHair',
    Top: 'primary',
    Bottom: 'secondary',
    Shoes: 'accent',
  },
  surfaces: PLAYER_SURFACES,
  faces: [],
  parts: {
    hair: {
      BUZZ: ['Hair_BUZZ'],
      SHORT: ['Hair_SHORT'],
      MESSY: ['Hair_MESSY'],
      PONYTAIL: ['Hair_PONYTAIL'],
      BUN: ['Hair_BUN'],
      LONG: ['Hair_LONG'],
    },
    facialHair: {
      STUBBLE: ['FacialHair_STUBBLE'],
      MUSTACHE: ['FacialHair_MUSTACHE'],
      BEARD: ['FacialHair_BEARD'],
      FULL_BEARD: ['FacialHair_FULL_BEARD'],
    },
  },
};

/**
 * Proportion corrections shared by both bodies (#198, agent's choice): a larger head on a
 * shorter neck and smaller hands. Each body also shortens its own torso and rebalances its arm.
 */
const PLAYER_SIZE = { Head: 1.1, 'Hand.L': 0.78, 'Hand.R': 0.78 } as const;
const PLAYER_LENGTH = { Head: 0.75 } as const;

/**
 * An arm rebalanced so the forearm is about 0.87 of the upper arm (#40, for #211), as a real
 * arm's is. The stock forearm is the longer of the two. `upper` scales the upper arm (the
 * `LowerArm` bone's offset), `fore` the forearm (the `Hand` bone's). Shoulder to wrist stays the
 * same length, so combat reach, the flashlight grip and the fingertips at mid-thigh hold.
 */
const armLength = (upper: number, fore: number) =>
  ({ 'LowerArm.L': upper, 'LowerArm.R': upper, 'Hand.L': fore, 'Hand.R': fore }) as const;

const PLAYER_FEET = ['Foot.L', 'Foot.R'] as const;

/** The hips and legs: under a block, locomotion keeps them, so the feet step (#231). */
const PLAYER_LOWER_BODY = [
  'Root',
  'Hips',
  'UpperLeg.L',
  'LowerLeg.L',
  'Foot.L',
  'UpperLeg.R',
  'LowerLeg.R',
  'Foot.R',
] as const;

/** The torso (hips to chest) and each thigh, which the forearms and hands stay out of. */
const PLAYER_ARM_CLEARANCE: ArmClearanceSpec = {
  solids: [
    { axis: 'Torso', bones: ['Hips', 'Abdomen', 'Torso', 'Chest'] },
    { axis: 'UpperLeg.L', bones: ['UpperLeg.L'] },
    { axis: 'UpperLeg.R', bones: ['UpperLeg.R'] },
  ],
  arms: [
    ['UpperArm.L', 'LowerArm.L', 'Hand.L', 'Middle2.L', 'Thumb2.L'],
    ['UpperArm.R', 'LowerArm.R', 'Hand.R', 'Middle2.R', 'Thumb2.R'],
  ],
  margin: 0.03,
};

/**
 * The male base body: a CC0 Quaternius "Modular Men" body in plain clothes (T-shirt, jeans,
 * trainers), its own hair removed. It has no clips of its own: Idle, Walk, Run and Jump come from
 * a Quaternius "Ultimate Animated Character Pack" rig (same bone names, both bound in a T-pose)
 * and are retargeted at load. Crouching is a pose layered on the clips; falling holds a frame of
 * the jump. No face morphs yet.
 */
export const MALE_RIG: CharacterRig = {
  asset: 'models/player-male',
  // 1.83 units to the crown, plus a hair allowance (1.86) → 1.8 m; ×1.031 for the shorter
  // torso and neck of `proportions`.
  scale: 0.998,
  facing: Math.PI,
  clips: PLAYER_CLIPS,
  gaits: PLAYER_GAITS,
  combatClips: PLAYER_COMBAT_CLIPS,
  severBones: PLAYER_SEVER_BONES,
  hitBones: PLAYER_HIT_BONES,
  animations: PLAYER_ANIMATIONS,
  appearance: PLAYER_APPEARANCE,
  feet: PLAYER_FEET,
  lowerBody: PLAYER_LOWER_BODY,
  armClearance: PLAYER_ARM_CLEARANCE,
  // The chest segment is the masculine body's longest: shorten it and the neck.
  proportions: {
    size: PLAYER_SIZE,
    length: { ...PLAYER_LENGTH, ...armLength(1.33, 0.9), Chest: 0.82, Neck: 0.85 },
  },
};

/**
 * The female base body: a CC0 Quaternius "Modular Women" body dressed the same way as the male
 * one (T-shirt, trousers, trainers), on a skeleton with the same bone names, driven by the same
 * clips and the same appearance map.
 */
export const FEMALE_RIG: CharacterRig = {
  asset: 'models/player-female',
  // 1.81 units to the crown, plus the same hair allowance (1.84) → 1.8 m; ×1.017 for
  // `proportions`.
  scale: 0.995,
  facing: Math.PI,
  clips: PLAYER_CLIPS,
  gaits: PLAYER_GAITS,
  combatClips: PLAYER_COMBAT_CLIPS,
  severBones: PLAYER_SEVER_BONES,
  hitBones: PLAYER_HIT_BONES,
  animations: PLAYER_ANIMATIONS,
  appearance: PLAYER_APPEARANCE,
  feet: PLAYER_FEET,
  lowerBody: PLAYER_LOWER_BODY,
  armClearance: PLAYER_ARM_CLEARANCE,
  proportions: {
    size: PLAYER_SIZE,
    length: { ...PLAYER_LENGTH, ...armLength(1.29, 0.93), Chest: 0.9, Neck: 0.85 },
  },
};

/** The player rig for each body frame. */
export const PLAYER_RIGS: Readonly<Record<BodyFrame, CharacterRig>> = {
  MASCULINE: MALE_RIG,
  FEMININE: FEMALE_RIG,
};

/** The default player body (looks from before body frames, the look-dev stand-in). */
export const PLACEHOLDER_RIG: CharacterRig = MALE_RIG;
