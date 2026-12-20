/**
 * Stop-motion movement (#137): a creature that holds perfectly still, then snaps to a new pose.
 * Every number comes from a `stop-motion` content definition (`@fch/content`), so the look-dev
 * scene, the Scare Director (#76) and night stalking (#81) share one implementation. This module
 * is pure and seeded: the same seed and inputs always give the same jerks.
 */
import { createRng, type Rng, type Seed } from '@fch/shared';

export interface Range {
  readonly min: number;
  readonly max: number;
}

/** One stop-motion channel: hold for a time in `hold`, then snap in `snapSeconds`. */
export interface JerkTiming {
  readonly hold: Range;
  readonly snapSeconds: number;
}

/** Structurally the `stop-motion` content type, so a content definition can be passed in. */
export interface StopMotionConfig {
  readonly travel: JerkTiming & {
    readonly step: Range;
    readonly skipAhead: { readonly chance: number; readonly factor: number };
    readonly stopDistance: number;
  };
  readonly headTrack: JerkTiming & {
    readonly maxYawDeg: number;
    readonly maxPitchDeg: number;
    readonly tiltDeg: number;
    readonly range: number;
  };
  readonly eyeTrackDeg: number;
  readonly fingerFlex: JerkTiming & { readonly amount: Range };
}

/** A held value that snaps between targets. */
export interface JerkState {
  value: number[];
  from: number[];
  to: number[];
  /** Seconds left in the current hold. */
  holdLeft: number;
  /** Seconds into the current snap, or -1 while holding. */
  snapT: number;
}

export function createJerk(value: readonly number[], holdLeft = 0): JerkState {
  return { value: [...value], from: [...value], to: [...value], holdLeft, snapT: -1 };
}

/**
 * Snap progress for `k` in 0..1: front-loaded, so the first frame of a jerk already covers most
 * of the distance (it reads as a snap, never a glide).
 */
export function snapEase(k: number): number {
  const c = Math.min(1, Math.max(0, k));
  return 1 - (1 - c) ** 3;
}

/**
 * Advance a channel by `dt`. While holding, `value` does not change at all. When the hold runs
 * out, `pick` chooses the next target (or `null` to keep holding) and the snap starts in the
 * same tick. Returns true on the tick a snap starts.
 */
export function stepJerk(
  s: JerkState,
  timing: JerkTiming,
  dt: number,
  rng: Rng,
  pick: (current: readonly number[]) => number[] | null,
): boolean {
  let started = false;
  if (s.snapT < 0) {
    s.holdLeft -= dt;
    if (s.holdLeft > 0) return false;
    const target = pick(s.value);
    if (!target) {
      s.holdLeft = rng.float(timing.hold.min, timing.hold.max);
      return false;
    }
    s.from = [...s.value];
    s.to = target;
    s.snapT = 0;
    started = true;
  }
  s.snapT += dt;
  const k = timing.snapSeconds > 0 ? s.snapT / timing.snapSeconds : 1;
  const e = snapEase(k);
  for (let i = 0; i < s.value.length; i++) {
    s.value[i] = s.from[i]! + (s.to[i]! - s.from[i]!) * e;
  }
  if (k >= 1) {
    s.value = [...s.to];
    s.snapT = -1;
    s.holdLeft = rng.float(timing.hold.min, timing.hold.max);
  }
  return started;
}

export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface StalkerState {
  /** `[x, z, yaw]`: ground position and body facing (yaw 0 faces +z). */
  readonly travel: JerkState;
  /** `[yaw, pitch, roll]` of the head relative to the body, radians. */
  readonly head: JerkState;
  /** One curl amount (0..1) per finger. */
  readonly fingers: JerkState;
  /** Eye direction inside the head `[yaw, pitch]`, radians; follows the target every tick. */
  eyes: [number, number];
  /** Index of the player the head is tracking, or -1. */
  tracked: number;
  readonly rng: { travel: Rng; head: Rng; fingers: Rng };
}

export interface StalkerInput {
  readonly dt: number;
  /** Where it is creeping toward, or null to stay put. */
  readonly goal: { readonly x: number; readonly z: number } | null;
  /** World position of the head, for aiming the head and eyes. */
  readonly headPosition: Point3;
  /** Positions players look from (their heads). */
  readonly players: readonly Point3[];
}

export interface StalkerStep {
  /** A travel jerk started this tick (play the snap sound). */
  readonly snapped: boolean;
}

const DEG = Math.PI / 180;

/** Shortest signed angle from `a` to `b`. */
export function angleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

/** Yaw (0 = +z, toward +x positive) from one point to another on the ground. */
export function yawTo(from: { x: number; z: number }, to: { x: number; z: number }): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

/** The nearest point within `range`, or -1. */
export function nearestIndex(from: Point3, points: readonly Point3[], range = Infinity): number {
  let best = -1;
  let bestD = range;
  points.forEach((p, i) => {
    const d = Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export function createStalker(
  seed: Seed,
  at: { x: number; z: number; yaw: number },
  fingerCount: number,
  cfg: StopMotionConfig,
): StalkerState {
  const rng = createRng(seed);
  const r = { travel: rng.fork('travel'), head: rng.fork('head'), fingers: rng.fork('fingers') };
  const tilt = cfg.headTrack.tiltDeg * DEG;
  return {
    travel: createJerk(
      [at.x, at.z, at.yaw],
      r.travel.float(cfg.travel.hold.min, cfg.travel.hold.max),
    ),
    // He starts with his head already cocked: never a neutral, upright pose.
    head: createJerk([0, 0, tilt * 0.6], r.head.float(0, cfg.headTrack.hold.max)),
    fingers: createJerk(
      Array.from({ length: fingerCount }, () =>
        r.fingers.float(cfg.fingerFlex.amount.min, cfg.fingerFlex.amount.max),
      ),
      r.fingers.float(0, cfg.fingerFlex.hold.max),
    ),
    eyes: [0, 0],
    tracked: -1,
    rng: r,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Direction from the head to a player, relative to the body: `[yaw, pitch]`. */
function aimAt(head: Point3, p: Point3, bodyYaw: number): [number, number] {
  const yaw = angleDelta(bodyYaw, yawTo(head, p));
  const pitch = Math.atan2(p.y - head.y, Math.hypot(p.x - head.x, p.z - head.z));
  return [yaw, pitch];
}

/** Advance a stalker one tick: travel jerks, head re-aims, finger flexes and eye tracking. */
export function stepStalker(
  s: StalkerState,
  cfg: StopMotionConfig,
  input: StalkerInput,
): StalkerStep {
  const { dt, goal, headPosition, players } = input;
  const t = cfg.travel;
  const snapped = stepJerk(s.travel, t, dt, s.rng.travel, ([x, z, yaw]) => {
    if (!goal) return null;
    const dx = goal.x - x!;
    const dz = goal.z - z!;
    const dist = Math.hypot(dx, dz);
    const room = dist - t.stopDistance;
    if (room <= 1e-3) return null;
    let step = s.rng.travel.float(t.step.min, t.step.max);
    if (s.rng.travel.next() < t.skipAhead.chance) step *= t.skipAhead.factor;
    step = Math.min(step, room);
    const face = Math.atan2(dx, dz);
    return [x! + (dx / dist) * step, z! + (dz / dist) * step, yaw! + angleDelta(yaw!, face)];
  });

  const h = cfg.headTrack;
  const bodyYaw = s.travel.value[2]!;
  s.tracked = nearestIndex(headPosition, players, h.range);
  const target = s.tracked >= 0 ? players[s.tracked]! : null;
  stepJerk(s.head, h, dt, s.rng.head, () => {
    const tilt = h.tiltDeg * DEG;
    // Always a cocked head: a random roll of at least a third of the maximum, either way.
    const roll = s.rng.head.float(tilt / 3, tilt) * (s.rng.head.next() < 0.5 ? -1 : 1);
    if (!target) return [s.rng.head.float(-0.3, 0.3), -0.25, roll];
    const [yaw, pitch] = aimAt(headPosition, target, bodyYaw);
    return [
      clamp(yaw, -h.maxYawDeg * DEG, h.maxYawDeg * DEG),
      clamp(pitch, -h.maxPitchDeg * DEG, h.maxPitchDeg * DEG),
      roll,
    ];
  });

  const f = cfg.fingerFlex;
  stepJerk(s.fingers, f, dt, s.rng.fingers, (cur) =>
    cur.map(() => s.rng.fingers.float(f.amount.min, f.amount.max)),
  );

  // The eyes keep following the target between head jerks, within their own small range.
  const eyeMax = cfg.eyeTrackDeg * DEG;
  if (target) {
    const [yaw, pitch] = aimAt(headPosition, target, bodyYaw);
    s.eyes = [
      clamp(angleDelta(s.head.value[0]!, yaw), -eyeMax, eyeMax),
      clamp(pitch - s.head.value[1]!, -eyeMax, eyeMax),
    ];
  } else {
    s.eyes = [0, 0];
  }
  return { snapped };
}
