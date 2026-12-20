import type { BodyFrame } from '@fch/protocol';
import type { SeverablePart } from '@fch/content';
import type { RigAppearance } from './appearance';
import type { CombatClip } from './combat-pose';
import type { LocomotionState } from './locomotion';
import type { PoseOffset } from './crouch-clip';
import type { SurfaceSpec } from './surfaces';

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
  /** Combat clips (#40), layered over locomotion while a combat action plays. */
  combatClips?: Readonly<Record<CombatClip, ClipSource>>;
  /**
   * Bones that root each severable part (#40), as authored. A severed part's bone collapses to
   * nothing (its skinned limb with it) and a severed piece flies off; a part with two sides lists
   * both, and the hit picks one.
   */
  severBones?: Readonly<Record<SeverablePart, readonly string[]>>;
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
    /** Clips kept in place horizontally only: a roll keeps its dip, a death its fall (#40). */
    groundedInPlace?: readonly string[];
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

/** Every locomotion state on the shared Quaternius clips (same bone names on both bodies). */
const PLAYER_CLIPS: CharacterRig['clips'] = {
  idle: { clip: 'Idle' },
  walk: { clip: 'Walk' },
  run: { clip: 'Run' },
  sprint: { clip: 'Run', rate: 1.25 },
  crouchIdle: { clip: 'Idle', pose: CROUCH },
  crouchWalk: { clip: 'Walk', pose: CROUCH },
  jump: { clip: 'Jump', once: true },
  fall: { clip: 'Jump', holdAt: 0.55 },
};

/** Guard up: both forearms raised in front of the face, elbows in (layered on Idle, #40). */
const BLOCK: PoseOffset = {
  bend: {
    'UpperArm.L': { x: -1.15, y: 0, z: -0.35 },
    'UpperArm.R': { x: -1.15, y: 0, z: 0.35 },
    'LowerArm.L': { x: -1.5, y: 0, z: 0 },
    'LowerArm.R': { x: -1.5, y: 0, z: 0 },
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
  block: { clip: 'Idle', pose: BLOCK },
  dodge: { clip: 'Roll', once: true },
  stagger: { clip: 'RecieveHit', once: true },
  defeated: { clip: 'Death', once: true },
  flinch: { clip: 'RecieveHit', once: true },
};

const PLAYER_SEVER_BONES: NonNullable<CharacterRig['severBones']> = {
  HEAD: ['Head'],
  ARM: ['UpperArm.L', 'UpperArm.R'],
  LEG: ['LowerLeg.L', 'LowerLeg.R'],
};

const PLAYER_ANIMATIONS: NonNullable<CharacterRig['animations']> = {
  asset: 'models/player-animations',
  hip: 'Hips',
  rest: 'Idle',
  inPlace: ['Jump'],
  groundedInPlace: ['Punch', 'SwordSlash', 'Roll', 'RecieveHit', 'Death'],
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
 * The male base body: a CC0 Quaternius "Modular Men" body in plain clothes (T-shirt, jeans,
 * trainers), its own hair removed. It has no clips of its own: Idle, Walk, Run and Jump come from
 * a Quaternius "Ultimate Animated Character Pack" rig (same bone names, both bound in a T-pose)
 * and are retargeted at load. Crouching is a pose layered on the clips; falling holds a frame of
 * the jump. No face morphs yet.
 */
export const MALE_RIG: CharacterRig = {
  asset: 'models/player-male',
  // 1.83 units to the crown, plus a hair allowance (1.86) → 1.8 m.
  scale: 0.968,
  facing: Math.PI,
  clips: PLAYER_CLIPS,
  combatClips: PLAYER_COMBAT_CLIPS,
  severBones: PLAYER_SEVER_BONES,
  animations: PLAYER_ANIMATIONS,
  appearance: PLAYER_APPEARANCE,
};

/**
 * The female base body: a CC0 Quaternius "Modular Women" body dressed the same way as the male
 * one (T-shirt, trousers, trainers), on a skeleton with the same bone names, driven by the same
 * clips and the same appearance map.
 */
export const FEMALE_RIG: CharacterRig = {
  asset: 'models/player-female',
  // 1.81 units to the crown, plus the same hair allowance (1.84) → 1.8 m.
  scale: 0.979,
  facing: Math.PI,
  clips: PLAYER_CLIPS,
  combatClips: PLAYER_COMBAT_CLIPS,
  severBones: PLAYER_SEVER_BONES,
  animations: PLAYER_ANIMATIONS,
  appearance: PLAYER_APPEARANCE,
};

/** The player rig for each body frame. */
export const PLAYER_RIGS: Readonly<Record<BodyFrame, CharacterRig>> = {
  MASCULINE: MALE_RIG,
  FEMININE: FEMALE_RIG,
};

/** The default player body (looks from before body frames, the look-dev stand-in). */
export const PLACEHOLDER_RIG: CharacterRig = MALE_RIG;
