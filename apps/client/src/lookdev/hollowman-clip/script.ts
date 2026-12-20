/**
 * The Hollowman look-dev clip (#137): three short shots for the owner's sign-off, with the
 * screenshots taken as stills from the same shots. Pure data and pure functions (no three.js),
 * so the in-page clip director and the clip tool (`tools/demo-video`, sound) agree frame by
 * frame. His travel comes from the stop-motion rules in `@fch/sim`, stepped once per frame
 * from a fixed seed, so every render is identical.
 *
 * World layout is the look-dev camp's: the fire is at the origin, its light reaches 9 m, and the
 * pines start 13 m out.
 */
import { loadGameContent, PresenceType, StopMotionType } from '@fch/content';
import {
  ambientVolume,
  createStalker,
  lightGutter,
  presenceStrength,
  stepStalker,
  type PresenceConfig,
  type StopMotionConfig,
} from '@fch/sim';
import { DEFAULT_LOOK } from '../../engine/look/look-settings';
import { sample, type Track } from '../demo/tracks';

export const CLIP_FPS = 30;
/** Output size in pixels (captured at deviceScaleFactor 2 from a half-size viewport). */
export const CLIP_SIZE = { width: 1920, height: 1080 } as const;
/** Which content drives him: the look-dev uses the game's definitions, nothing special-cased. */
export const CLIP_CONTENT = { motion: 'stop-motion.hollowman', presence: 'presence.hollowman' };
const FIRE_RADIUS = DEFAULT_LOOK.fire.radius;

type V2 = readonly [number, number];
type V3 = readonly [number, number, number];

export interface ClipShot {
  readonly name: string;
  readonly start: number;
  readonly end: number;
  /** Where the player stands; the player is who he tracks and who hears him. */
  readonly player: V2;
  /** Where the player (and the flashlight) aims, as a point to look at. */
  readonly aimAt: Track<V3>;
  readonly flashlight: boolean;
  /** How far in front of the player the flashlight is held (default 0.75 m). */
  readonly flashlightReach?: number;
  /** Over-the-shoulder side, or a free camera. */
  readonly side?: 1 | -1;
  readonly camera?: { readonly position: V3; readonly target: V3 };
  /** Where he is when the shot starts (holding still), and where he creeps toward. */
  readonly hollowman: { readonly at: V2; readonly toward: V2 | null };
  /** He is out of sight (and has no presence) until this video time. */
  readonly appearsAt?: number;
  /**
   * Seed of his stop-motion in this shot (default `clip/<name>`). Agent's choice: picked so the
   * close-up's last jerk is a skip-ahead that lands him at arm's length.
   */
  readonly seed?: string;
  /** The review still for this shot, in video seconds (see `CLIP_STILLS`). */
  readonly still: number;
}

/**
 * Agent's choice of staging. 1: he appears at the treeline at the edge of the firelight and
 * creeps to the light's edge (the fire gutters, the insects stop). 2: the flashlight's beam
 * stops with its edge on him as he jerks closer. 3: a low close-up as he snaps in to arm's
 * length.
 */
export const CLIP_SHOTS: readonly ClipShot[] = [
  {
    name: 'treeline',
    start: 0,
    end: 5.5,
    player: [2.0, 0.9],
    aimAt: [
      { t: 0, v: [-3.4, 1.5, -11] },
      { t: 5.5, v: [-3.2, 1.7, -10.2] },
    ],
    flashlight: false,
    camera: { position: [-1.5, 1.2, -3.4], target: [-3.3, 1.85, -10] },
    hollowman: { at: [-4.3, -12.8], toward: [-2.9, -8.6] },
    appearsAt: 1.2,
    still: 4.8,
  },
  {
    name: 'flashlightEdge',
    start: 5.5,
    end: 10,
    player: [-4.6, -7.4],
    aimAt: [
      { t: 5.5, v: [-10.8, 1.3, -8.6] },
      { t: 8, v: [-9.2, 1.7, -11.2] },
      { t: 9.3, v: [-8.75, 2.7, -11.65] },
    ],
    flashlight: true,
    side: 1,
    hollowman: { at: [-8.6, -14.6], toward: [-6.2, -10.4] },
    still: 9.6,
  },
  {
    name: 'closeUp',
    start: 10,
    end: 14.5,
    player: [-5, -10.6],
    aimAt: [
      { t: 10, v: [-7.2, 1.6, -14.6] },
      { t: 12.6, v: [-6.0, 2.2, -12.4] },
      { t: 13.0, v: [-6.63, 2.05, -11.82] },
    ],
    flashlight: true,
    camera: { position: [-5.22, 1.6, -11.08], target: [-5.97, 2.12, -12.44] },
    hollowman: { at: [-8.03, -16.27], toward: [-5.73, -11.97] },
    flashlightReach: 0.2,
    seed: 'clip/closeUp/150',
    still: 13.1,
  },
];

export const CLIP_DURATION = CLIP_SHOTS[CLIP_SHOTS.length - 1]!.end;
export const CLIP_FRAMES = Math.round(CLIP_DURATION * CLIP_FPS);

/** The three review stills the issue asks for, by name. */
export const CLIP_STILLS = {
  'hollowman-treeline': CLIP_SHOTS[0]!.still,
  'hollowman-flashlight-edge': CLIP_SHOTS[1]!.still,
  'hollowman-close-snap': CLIP_SHOTS[2]!.still,
} as const;

export function shotAt(t: number): ClipShot {
  return CLIP_SHOTS.find((s) => t >= s.start && t < s.end) ?? CLIP_SHOTS[CLIP_SHOTS.length - 1]!;
}

/** Ground-plane yaw that faces from `from` toward `to` (0 = +z). */
const faceYaw = (from: V2, to: V2) => Math.atan2(to[0] - from[0], to[1] - from[1]);

/** The player's aim at time `t`: yaw and pitch for the look-dev controls (forward = -z at 0). */
export function aimAt(shot: ClipShot, t: number): { yaw: number; pitch: number } {
  const [x, y, z] = sample(shot.aimAt, t);
  const dx = x - shot.player[0];
  const dz = z - shot.player[1];
  const eye = 1.6;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(y - eye, Math.hypot(dx, dz)) };
}

/** Everything the director and the sound need about one frame. */
export interface ClipFrame {
  readonly t: number;
  readonly shot: number;
  readonly visible: boolean;
  /** His ground position and facing. */
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  /** A travel jerk started this frame (bark-snap sound, and the scare burst up close). */
  readonly snapped: boolean;
  /** Distance from the player (the listener) to him. */
  readonly distance: number;
  /** Presence strength at the player, 0..1 (his breathing and creaking). */
  readonly presence: number;
  /** Volume of nearby insects at the player, 0..1. */
  readonly insects: number;
  /** The fire's output multiplier (≤ 1) from his presence at its light's edge. */
  readonly fireGutter: number;
  /** Distance from the player to the fire. */
  readonly fireDistance: number;
}

export interface ClipContent {
  readonly motion: StopMotionConfig & { readonly snapSounds: readonly string[] };
  readonly presence: PresenceConfig & { readonly loopSound?: string };
}

export function clipContent(): ClipContent {
  const content = loadGameContent();
  return {
    motion: content.require(StopMotionType, CLIP_CONTENT.motion),
    presence: content.require(PresenceType, CLIP_CONTENT.presence),
  };
}

/**
 * Step his travel through the whole clip, one stop-motion tick per frame. Each shot starts with
 * him placed (a cut). The goal stops him `stopDistance` short of `toward`.
 */
export function simulateClip(c: ClipContent = clipContent()): ClipFrame[] {
  const dt = 1 / CLIP_FPS;
  const out: ClipFrame[] = [];
  let shotIndex = -1;
  let stalker = createStalker('clip', { x: 0, z: 0, yaw: 0 }, 1, c.motion);
  for (let f = 0; f < CLIP_FRAMES; f++) {
    const t = f / CLIP_FPS;
    const shot = shotAt(t);
    const index = CLIP_SHOTS.indexOf(shot);
    if (index !== shotIndex) {
      shotIndex = index;
      const { at, toward } = shot.hollowman;
      stalker = createStalker(
        shot.seed ?? `clip/${shot.name}`,
        { x: at[0], z: at[1], yaw: faceYaw(at, toward ?? shot.player) },
        1,
        c.motion,
      );
    }
    const visible = t >= (shot.appearsAt ?? shot.start);
    const goal = shot.hollowman.toward;
    const { snapped } = stepStalker(stalker, c.motion, {
      dt,
      goal: visible && goal ? { x: goal[0], z: goal[1] } : null,
      headPosition: { x: 0, y: 0, z: 0 },
      players: [],
    });
    const [x, z, yaw] = stalker.travel.value as [number, number, number];
    const [px, pz] = shot.player;
    const distance = Math.hypot(x - px, z - pz);
    const far = visible ? distance : Infinity;
    out.push({
      t,
      shot: index,
      visible,
      x,
      z,
      yaw,
      snapped: visible && snapped,
      distance,
      presence: visible ? presenceStrength(c.presence, distance) : 0,
      insects: ambientVolume(c.presence, far),
      fireGutter: visible ? lightGutter(c.presence, Math.hypot(x, z), FIRE_RADIUS, t) : 1,
      fireDistance: Math.hypot(px, pz),
    });
  }
  return out;
}
