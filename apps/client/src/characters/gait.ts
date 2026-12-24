/**
 * Authored gait cycles (#231, ADR 0053): walk, jog, run, side-steps and a backpedal, built at
 * load on each rig's own skeleton. Every cycle is keyframed from a handful of gait numbers
 * (cadence, stance, foot roll, pelvis and arm motion), and the legs are solved with two-bone IK
 * so a planted foot moves backwards at exactly the clip's authored speed: played at that speed,
 * nothing slides. Original work of this project (no third-party animation data), so it needs no
 * asset licence beyond the repository's own.
 *
 * Conventions (model space of the source scene, before the rig's facing turn): forward is +Z,
 * the character's left is +X, up is +Y. Clips are played in place (the sim moves the body).
 */
import {
  AnimationClip,
  type Bone,
  type Object3D,
  PropertyBinding,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
  AnimationMixer,
  LoopOnce,
} from 'three';
import { findSoles } from './ground-contact';
import { aimBone, solveTwoBone } from './ik';

/** Which way a cycle travels, relative to the body's facing. */
export type GaitDirection = 'FORWARD' | 'BACKWARD' | 'LEFT' | 'RIGHT';

/** The numbers one gait cycle is built from (angles in radians, lengths in metres). */
export interface GaitSpec {
  /** Clip name. */
  readonly name: string;
  readonly direction: GaitDirection;
  /** Ground speed the cycle is authored for (m/s); feet plant at exactly this speed. */
  readonly speed: number;
  /** Steps per minute (two steps per cycle). */
  readonly cadence: number;
  /** Fraction of the cycle each foot is on the ground (over 0.5 walks, under 0.5 runs). */
  readonly duty: number;
  /** Where the planted foot's travel is centred, ahead (+) of the hip, along the travel. */
  readonly plantCentre: number;
  /** Feet's distance from the midline. */
  readonly stanceWidth: number;
  /** Hips below standing height, on average (knees soften). */
  readonly pelvisDrop: number;
  /** Hip rise and fall (half of peak to peak). Walks peak mid-stance; runs dip there. */
  readonly bob: number;
  /** Hips over the planted foot, sideways (half of peak to peak). */
  readonly sway: number;
  /** Pelvis turn (yaw), hip drop on the swing side (roll). */
  readonly pelvisYaw: number;
  readonly pelvisRoll: number;
  /** Chest turn against the pelvis. */
  readonly chestYaw: number;
  /** Forward lean of the whole torso. */
  readonly lean: number;
  /** Toes up at heel strike, and down at toe-off. */
  readonly heelStrike: number;
  readonly toeOff: number;
  /** Fractions of stance: the heel rolls flat by `flatAt`; the heel lifts at `heelOffAt`. */
  readonly flatAt: number;
  readonly heelOffAt: number;
  /** Ankle clearance at the top of the swing. */
  readonly swingLift: number;
  /** 0..1: how far the heel folds up behind early in the swing (a run's tight recovery). */
  readonly heelKick: number;
  /**
   * A run's swing leg, authored in joint space (forward gaits; omitted: the ankle follows its
   * path): the knee's peak bend early in the swing (the heel comes up behind, towards the
   * buttock) and the thigh's peak lift ahead of the pelvis later in it (the knee drives forward),
   * radians. Both ease in from toe-off and out to the landing the path already makes.
   */
  readonly swingKnee?: number;
  readonly swingHip?: number;
  /** Shoulder swing (each way) and its centre (positive: forward). */
  readonly armSwing: number;
  readonly armCarry: number;
  /** Elbow bend, and the extra bend as an arm swings forward. */
  readonly elbow: number;
  readonly elbowSwing: number;
  /** Upper arms out from the body (clears the hips and thighs). */
  readonly armSpread: number;
  /** Arms cross a little towards the midline as they come forward (runs). */
  readonly armCross: number;
  /** Fingers loosely curled (radians at the knuckles; the middle joints bend about half). */
  readonly fingerCurl: number;
  /** Feet turned out. */
  readonly toeOut: number;
  /** Keyframes per cycle. */
  readonly frames: number;
}

/**
 * The gait set (agent's choice; numbers from walking and running biomechanics, tuned on the
 * capture sheet). Speeds match the sim's walk (stick fully pushed, 3.6 m/s, a jog) and sprint
 * (6.4 m/s); a part-pushed stick walks.
 */
export const GAITS = {
  walk: {
    name: 'GaitWalk',
    direction: 'FORWARD',
    speed: 1.5,
    cadence: 112,
    duty: 0.62,
    plantCentre: -0.1,
    stanceWidth: 0.1,
    pelvisDrop: 0.0,
    bob: 0.012,
    sway: 0.018,
    pelvisYaw: 0.09,
    pelvisRoll: 0.05,
    chestYaw: 0.07,
    lean: 0.05,
    heelStrike: 0.3,
    toeOff: 0.42,
    flatAt: 0.18,
    heelOffAt: 0.55,
    swingLift: 0.09,
    heelKick: 0.1,
    armSwing: 0.3,
    armCarry: -0.02,
    elbow: 0.2,
    elbowSwing: 0.25,
    armSpread: 0.17,
    armCross: 0.02,
    fingerCurl: 0.25,
    toeOut: 0.09,
    frames: 40,
  },
  jog: {
    name: 'GaitJog',
    direction: 'FORWARD',
    speed: 3.6,
    cadence: 170,
    duty: 0.34,
    plantCentre: -0.17,
    stanceWidth: 0.075,
    pelvisDrop: 0.015,
    bob: 0.016,
    sway: 0.01,
    pelvisYaw: 0.13,
    pelvisRoll: 0.06,
    chestYaw: 0.13,
    lean: 0.12,
    heelStrike: 0.1,
    toeOff: 0.62,
    flatAt: 0.15,
    heelOffAt: 0.45,
    swingLift: 0.12,
    heelKick: 0.5,
    swingKnee: 1.32,
    swingHip: 0.62,
    armSwing: 0.48,
    armCarry: -0.1,
    elbow: 1.55,
    elbowSwing: 0.3,
    armSpread: 0.2,
    armCross: 0.16,
    fingerCurl: 1.45,
    toeOut: 0.06,
    frames: 32,
  },
  run: {
    name: 'GaitRun',
    direction: 'FORWARD',
    speed: 6.4,
    cadence: 192,
    duty: 0.24,
    plantCentre: -0.2,
    stanceWidth: 0.065,
    pelvisDrop: 0.01,
    bob: 0.025,
    sway: 0.006,
    pelvisYaw: 0.17,
    pelvisRoll: 0.06,
    chestYaw: 0.18,
    lean: 0.2,
    heelStrike: 0.04,
    toeOff: 0.78,
    flatAt: 0.15,
    heelOffAt: 0.3,
    swingLift: 0.08,
    heelKick: 0.85,
    swingKnee: 1.85,
    swingHip: 0.95,
    armSwing: 0.75,
    armCarry: -0.12,
    elbow: 1.55,
    elbowSwing: 0.35,
    armSpread: 0.2,
    armCross: 0.2,
    fingerCurl: 1.5,
    toeOut: 0.05,
    frames: 40,
  },
  strafeLeft: {
    name: 'GaitStrafeLeft',
    direction: 'LEFT',
    speed: 1.25,
    cadence: 170,
    duty: 0.46,
    plantCentre: 0,
    stanceWidth: 0.24,
    pelvisDrop: 0.06,
    bob: 0.008,
    sway: 0,
    pelvisYaw: 0.02,
    pelvisRoll: 0.04,
    chestYaw: 0.02,
    lean: 0.08,
    heelStrike: 0,
    toeOff: 0.12,
    flatAt: 0.1,
    heelOffAt: 0.7,
    swingLift: 0.07,
    heelKick: 0,
    armSwing: 0.05,
    armCarry: 0.1,
    elbow: 0.5,
    elbowSwing: 0.05,
    armSpread: 0.2,
    armCross: 0,
    fingerCurl: 0.5,
    toeOut: 0.12,
    frames: 30,
  },
  strafeRight: {
    name: 'GaitStrafeRight',
    direction: 'RIGHT',
    speed: 1.25,
    cadence: 170,
    duty: 0.46,
    plantCentre: 0,
    stanceWidth: 0.24,
    pelvisDrop: 0.06,
    bob: 0.008,
    sway: 0,
    pelvisYaw: 0.02,
    pelvisRoll: 0.04,
    chestYaw: 0.02,
    lean: 0.08,
    heelStrike: 0,
    toeOff: 0.12,
    flatAt: 0.1,
    heelOffAt: 0.7,
    swingLift: 0.07,
    heelKick: 0,
    armSwing: 0.05,
    armCarry: 0.1,
    elbow: 0.5,
    elbowSwing: 0.05,
    armSpread: 0.2,
    armCross: 0,
    fingerCurl: 0.5,
    toeOut: 0.12,
    frames: 30,
  },
  backpedal: {
    name: 'GaitBackpedal',
    direction: 'BACKWARD',
    speed: 1.3,
    cadence: 132,
    duty: 0.58,
    plantCentre: 0,
    stanceWidth: 0.11,
    pelvisDrop: 0.05,
    bob: 0.01,
    sway: 0.012,
    pelvisYaw: 0.06,
    pelvisRoll: 0.04,
    chestYaw: 0.05,
    lean: 0.1,
    // Backwards: the toes land first and the heel lifts last.
    heelStrike: -0.12,
    toeOff: -0.18,
    flatAt: 0.2,
    heelOffAt: 0.75,
    swingLift: 0.07,
    heelKick: 0.05,
    armSwing: 0.16,
    armCarry: 0.12,
    elbow: 0.55,
    elbowSwing: 0.12,
    armSpread: 0.19,
    armCross: 0,
    fingerCurl: 0.5,
    toeOut: 0.08,
    frames: 34,
  },
} as const satisfies Record<string, GaitSpec>;

export type GaitName = keyof typeof GAITS;

/** Seconds per cycle (two steps). */
export function cycleSeconds(spec: GaitSpec): number {
  return 120 / spec.cadence;
}

/** Bone names a gait drives (as authored; three sanitizes the dots away). */
export interface GaitBones {
  readonly hips: string;
  /** Pelvis to neck, bottom up. */
  readonly spine: readonly string[];
  readonly neck: string;
  readonly head: string;
  /** Per side, left then right: thigh, shin, foot. */
  readonly legs: readonly [readonly [string, string, string], readonly [string, string, string]];
  /** Per side, left then right: upper arm, forearm, hand. */
  readonly arms: readonly [readonly [string, string, string], readonly [string, string, string]];
  /** Per side, left then right: finger chains (base to tip), index first and pinky last. */
  readonly fingers: readonly [readonly (readonly string[])[], readonly (readonly string[])[]];
  /** Per side: the thumb's base bone (tells the palm's side of the hand). */
  readonly thumbs?: readonly [string, string];
}

const fingerChains = (side: 'L' | 'R') =>
  ['Index', 'Middle', 'Ring', 'Pinky'].map((f) => [2, 3, 4].map((i) => `${f}${i}.${side}`));

/** The Quaternius humanoid skeleton both player bodies share. */
export const QUATERNIUS_GAIT_BONES: GaitBones = {
  hips: 'Hips',
  spine: ['Abdomen', 'Torso', 'Chest'],
  neck: 'Neck',
  head: 'Head',
  legs: [
    ['UpperLeg.L', 'LowerLeg.L', 'Foot.L'],
    ['UpperLeg.R', 'LowerLeg.R', 'Foot.R'],
  ],
  arms: [
    ['UpperArm.L', 'LowerArm.L', 'Hand.L'],
    ['UpperArm.R', 'LowerArm.R', 'Hand.R'],
  ],
  fingers: [fingerChains('L'), fingerChains('R')],
  thumbs: ['Thumb2.L', 'Thumb2.R'],
};

function bone(root: Object3D, name: string): Bone {
  const found =
    root.getObjectByName(name) ?? root.getObjectByName(PropertyBinding.sanitizeNodeName(name));
  if (!found) throw new Error(`Gait: no bone "${name}"`);
  return found as Bone;
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** Ease in and out (smootherstep). */
/** Share of an authored swing, at each end, over which it hands over to the ankle path. */
const SWING_EDGE = 0.18;

/** The same at the landing end: longer, so the foot comes down at the path's own pace. */
const LANDING_EDGE = 0.3;

/**
 * Where the ball of the foot (the big-toe joint) lies, as a share of the way from the ankle to
 * the toe tip: about two thirds, as on a real foot.
 */
const BALL_OF_FOOT = 0.66;

/** Share of an authored swing by which the thigh has come through to its landing angle. */
const THIGH_ARRIVES = 0.8;

/** Share of a run's stance after which the peeling toe may lag its path (see `overreach`). */
const TOE_PEEL = 0.85;

/** How late a landing foot comes down: an exponent (< 1) on the swing's descent. */
const LANDING_DROP = 0.6;

/** Share of ground speed a foot carries (back, with the ground) as it lands and leaves. */
const LANDING_MATCH = 0.9;

/** Smootherstep from 0 to 1 that arrives with slope `v1` (still at rest, with no jerk, at 0). */
const easeInto = (t: number, v1: number) => {
  const s = Math.min(1, Math.max(0, t));
  const s3 = s * s * s;
  return s3 * (s * (s * 6 - 15) + 10) + v1 * s3 * (-4 + s * (7 - 3 * s));
};

/** Quintic with slope 1 at 0, and value, slope and curvature 0 at both ends otherwise. */
const launch = (t: number) => {
  const s = Math.min(1, Math.max(0, t));
  const s3 = s * s * s;
  return s + s3 * (-6 + s * (8 - 3 * s));
};

const ease = (t: number) => {
  const s = Math.min(1, Math.max(0, t));
  return s * s * s * (s * (s * 6 - 15) + 10);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/**
 * A smooth bump on [0, 1]: 0 with zero slope at both ends, 1 at `peak` (s^a (1 − s)^b, with a
 * and b at least 2 and a / (a + b) = peak).
 */
/** The middle value of the first run of numbers (a flight's frames) in `values`. */
const midFlight = (values: readonly number[]) => {
  const end = values.findIndex((v) => Number.isNaN(v));
  const run = end < 0 ? values : values.slice(0, end);
  return run.length > 0 ? run[Math.floor(run.length / 2)]! : 0;
};
const bump = (s: number, peak: number) => {
  if (s <= 0 || s >= 1) return 0;
  const a = Math.max(2, (2 * peak) / (1 - peak));
  const b = (a * (1 - peak)) / peak;
  const top = Math.pow(peak, a) * Math.pow(1 - peak, b);
  return (Math.pow(s, a) * Math.pow(1 - s, b)) / top;
};
const wrap01 = (x: number) => x - Math.floor(x);

interface Neutral {
  pos: Vector3;
  quat: Quaternion;
}

/** One foot's place in the cycle: where its ankle is and how its sole is pitched. */
interface FootPose {
  ankle: Vector3;
  /** Toes up (+) or down (-), radians. */
  pitch: number;
  planted: boolean;
  /** Where the knee points, for the leg's IK (an authored swing); null: forward. */
  pole: Vector3 | null;
}

/**
 * Builds gait clips for one model. The model must stand in the pose its other clips start from
 * (`neutral`: e.g. the first frame of its idle), and have proportions applied already.
 */
export class GaitBuilder {
  private readonly model: Object3D;
  private readonly bones: GaitBones;
  /** Uniform scale the model is drawn at (model units → metres). */
  private readonly scale: number;
  /** Bones that ride on the hips' motion without hanging from them (feminine thighs). */
  private readonly riders: Bone[];
  private readonly all: Bone[] = [];
  /** The bones as they were before the builder touched them (restored by `dispose`). */
  private readonly original = new Map<Bone, Neutral>();
  private readonly neutral = new Map<Bone, Neutral>();
  private readonly neutralWorld = new Map<Bone, Quaternion>();
  private readonly hips: Bone;
  /** Per leg: thigh, shin and foot length; heel and ball offsets from the ankle, flat. */
  private readonly legs: {
    bones: [Bone, Bone, Bone];
    l1: number;
    l2: number;
    heel: Vector3;
    ball: Vector3;
    restAnkle: Vector3;
  }[] = [];
  private readonly restHip = new Vector3();
  /** Riders' rest positions in the hips' space. */
  private readonly riderInHips = new Map<Bone, Vector3>();

  constructor(
    model: Object3D,
    bones: GaitBones,
    options: { scale: number; neutral?: AnimationClip; riders?: readonly string[] },
  ) {
    this.model = model;
    this.bones = bones;
    this.scale = options.scale;
    model.traverse((o) => {
      if ((o as Bone).isBone) this.all.push(o as Bone);
    });
    for (const b of this.all) {
      this.original.set(b, { pos: b.position.clone(), quat: b.quaternion.clone() });
    }
    // Sole points are measured in the rest pose (and cached for the model's ground contact).
    model.updateMatrixWorld(true);
    const soles = findSoles(
      model,
      bones.legs.map((l) => l[2]),
    );
    const stop = options.neutral ? poseAtStart(model, options.neutral) : () => {};
    model.updateMatrixWorld(true);
    for (const b of this.all) {
      this.neutral.set(b, { pos: b.position.clone(), quat: b.quaternion.clone() });
      this.neutralWorld.set(b, b.getWorldQuaternion(new Quaternion()));
    }
    this.hips = bone(model, bones.hips);
    this.hips.getWorldPosition(this.restHip);
    const hipsInverse = this.hips.matrixWorld.clone().invert();
    this.riders = (options.riders ?? [])
      .map((n) => bone(model, n))
      .filter((b) => !isDescendant(b, this.hips));
    for (const r of this.riders) {
      this.riderInHips.set(r, r.getWorldPosition(new Vector3()).applyMatrix4(hipsInverse));
    }
    bones.legs.forEach(([thigh, shin, foot], i) => {
      const t = bone(model, thigh);
      const s = bone(model, shin);
      const f = bone(model, foot);
      const pt = t.getWorldPosition(new Vector3());
      const ps = s.getWorldPosition(new Vector3());
      const pf = f.getWorldPosition(new Vector3());
      // Sole points in model space, measured from the ankle with the foot flat. Without them
      // (a rig with no foot skin), a foot 25 cm long with the ankle over its back fifth.
      let heel = new Vector3(0, -pf.y, -0.05);
      let ball = new Vector3(0, -pf.y, 0.14);
      const points = soles?.points[i];
      if (points) {
        const h = points[0].clone().applyMatrix4(f.matrixWorld).sub(pf);
        const toe = points[1].clone().applyMatrix4(f.matrixWorld).sub(pf);
        const tip = soles.tips[i]!.clone().applyMatrix4(f.matrixWorld).sub(pf);
        heel = new Vector3(0, Math.min(h.y, toe.y), h.z);
        // The ball of the foot, from the toe tip: the lowest front vertex can be anywhere on a
        // flat forefoot and moves with any change to the shoe's mesh (#231).
        ball = new Vector3(0, heel.y, tip.z * BALL_OF_FOOT);
      }
      this.legs.push({
        bones: [t, s, f],
        l1: pt.distanceTo(ps),
        l2: ps.distanceTo(pf),
        heel,
        ball,
        restAnkle: pf.clone(),
      });
    });
    // The neutral pose (an idle clip) can stand a little off the ground: drop the whole body so
    // the lowest flat sole touches y = 0, or every planted foot would hover by that much.
    const lift = Math.min(...this.legs.map((l) => l.restAnkle.y + l.heel.y));
    if (Number.isFinite(lift)) {
      this.restHip.y -= lift;
      for (const l of this.legs) l.restAnkle.y -= lift;
    }
    stop();
    this.reset();
  }

  /** Put the bones back as they were before the builder (the model is shared by clones). */
  dispose(): void {
    for (const b of this.all) {
      const o = this.original.get(b)!;
      b.position.copy(o.pos);
      b.quaternion.copy(o.quat);
    }
    this.model.updateMatrixWorld(true);
  }

  /** Build one cycle as a looping clip. */
  build(spec: GaitSpec): AnimationClip {
    const n = spec.frames;
    const period = cycleSeconds(spec);
    // Planted feet travel backwards (against the direction of travel) at the authored speed,
    // in model units.
    const travel = travelVector(spec.direction);
    const speed = spec.speed / this.scale;
    const stanceTravel = speed * spec.duty * period;
    const frames = [...Array(n + 1).keys()].map((f) => (f % n) / n);
    const soft = this.hipDrops(spec, travel, stanceTravel);
    const quats = new Map<Bone, number[]>();
    const positions = new Map<Bone, number[]>();
    const moved: Bone[] = [];
    const times: number[] = [];
    for (let f = 0; f <= n; f++) {
      const phase = frames[f]!;
      this.pose(spec, phase, travel, stanceTravel, soft[f % n]!);
      times.push((f / n) * period);
      for (const b of this.all) {
        let q = quats.get(b);
        if (!q) {
          q = [];
          quats.set(b, q);
          moved.push(b);
        }
        q.push(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      }
      for (const b of [this.hips, ...this.riders]) {
        let p = positions.get(b);
        if (!p) positions.set(b, (p = []));
        p.push(b.position.x, b.position.y, b.position.z);
      }
    }
    this.reset();
    const tracks = [
      ...moved.map(
        (b) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, times, quats.get(b)!),
      ),
      ...[...positions].map(([b, p]) => new VectorKeyframeTrack(`${b.name}.position`, times, p)),
    ];
    return new AnimationClip(spec.name, period, tracks);
  }

  /**
   * How far the hips drop at each of the cycle's frames, so no planted leg over-reaches (a
   * straight knee snaps), smoothed round the cycle: a walk then dips through double support and
   * vaults over the planted leg, as walking does.
   */
  private hipDrops(spec: GaitSpec, travel: Vector3, stanceTravel: number): number[] {
    const n = spec.frames;
    const need = [...Array(n).keys()].map((f) => this.overreach(spec, f / n, travel, stanceTravel));
    const smooth = Math.max(1, Math.round(n * 0.08));
    const drops = need.map((_, f) => {
      let peak = 0;
      for (let k = -smooth; k <= smooth; k++) {
        const w = 1 - Math.abs(k) / (smooth + 1);
        peak = Math.max(peak, need[(f + k + n) % n]! * w);
      }
      return peak;
    });
    const soft = drops.map((_, f) => {
      let sum = 0;
      let weight = 0;
      for (let k = -smooth; k <= smooth; k++) {
        const w = smooth + 1 - Math.abs(k);
        sum += drops[(f + k + n) % n]! * w;
        weight += w;
      }
      return Math.max(sum / weight, need[f]!);
    });
    return soft;
  }

  /**
   * The shape of a gait as built (for tests and tuning), at the left heel strike: how far ahead
   * of the hip the foot lands along the travel, and the knee's bend there (radians, 0 straight);
   * and over the cycle, the hips' rise and fall and the highest the lower ankle gets above its
   * flat height (the flight's lift). For the swing (radians): the knee's peak bend (heel
   * recovery), the thigh's peak lift ahead of the pelvis (hip flexion: knee drive), and, while
   * both feet are off the ground, the angle between the thighs (0: legs parallel): its smallest
   * (at touchdown, where a runner's knees come together) and at mid-flight (the scissor).
   */
  measure(spec: GaitSpec): {
    reach: number;
    swingReach: number;
    kneeAtContact: number;
    hipRange: number;
    lift: number;
    swingKnee: number;
    hipFlexion: number;
    flightSplit: number;
    midFlightSplit: number;
  } {
    const travel = travelVector(spec.direction);
    const stanceTravel = (spec.speed / this.scale) * spec.duty * cycleSeconds(spec);
    const soft = this.hipDrops(spec, travel, stanceTravel);
    const n = spec.frames;
    const L = this.legs[0]!;
    const [thigh, shin, foot] = L.bones;
    const pt = new Vector3();
    const ps = new Vector3();
    const pf = new Vector3();
    let low = Infinity;
    let high = -Infinity;
    let lift = 0;
    let reach = 0;
    let swingReach = -Infinity;
    let kneeAtContact = 0;
    let swingKnee = 0;
    let hipFlexion = -Infinity;
    let flightSplit = Infinity;
    const splits: number[] = [];
    const footState: FootPose = { ankle: new Vector3(), pitch: 0, planted: false, pole: null };
    const pelvisLean = spec.lean * 0.3;
    // A leg's thigh forward of straight down, and its knee's bend.
    const legAngles = (l: (typeof this.legs)[number]) => {
      const h = l.bones[0].getWorldPosition(new Vector3());
      const k = l.bones[1].getWorldPosition(new Vector3());
      const a = l.bones[2].getWorldPosition(new Vector3());
      const up = k.clone().sub(h);
      const thighAngle = Math.atan2(up.dot(travel), -up.y);
      const u = up.normalize();
      const v = a.sub(k).normalize();
      return { thigh: thighAngle, knee: Math.acos(Math.min(1, Math.max(-1, u.dot(v)))) };
    };
    for (let f = 0; f < n; f++) {
      this.pose(spec, f / n, travel, stanceTravel, soft[f]!);
      const planted = this.legs.map((_, i) => {
        this.footPose(spec, i, f / n, travel, stanceTravel, footState);
        return footState.planted;
      });
      const both = this.legs.map(legAngles);
      both.forEach((a, i) => {
        if (planted[i]) return;
        swingKnee = Math.max(swingKnee, a.knee);
        hipFlexion = Math.max(hipFlexion, a.thigh + pelvisLean);
      });
      if (!planted[0] && !planted[1]) {
        const split = Math.abs(both[0]!.thigh - both[1]!.thigh);
        flightSplit = Math.min(flightSplit, split);
        splits.push(split);
      } else if (splits.length > 0 && splits.length < n) {
        splits.push(NaN); // the end of a flight
      }
      const y = this.hips.getWorldPosition(pt).y;
      low = Math.min(low, y);
      high = Math.max(high, y);
      const lowest = Math.min(
        ...this.legs.map((l) => l.bones[2].getWorldPosition(pf).y - l.restAnkle.y),
      );
      lift = Math.max(lift, lowest);
      thigh.getWorldPosition(pt);
      swingReach = Math.max(swingReach, foot.getWorldPosition(pf).sub(pt).dot(travel));
      if (f === 0) {
        thigh.getWorldPosition(pt);
        shin.getWorldPosition(ps);
        foot.getWorldPosition(pf);
        reach = pf.clone().sub(pt).dot(travel);
        const upper = ps.clone().sub(pt).normalize();
        const lower = pf.clone().sub(ps).normalize();
        kneeAtContact = Math.acos(Math.min(1, Math.max(-1, upper.dot(lower))));
      }
    }
    this.reset();
    return {
      reach: reach * this.scale,
      swingReach: swingReach * this.scale,
      kneeAtContact,
      hipRange: (high - low) * this.scale,
      lift: lift * this.scale,
      swingKnee,
      hipFlexion,
      flightSplit,
      midFlightSplit: midFlight(splits),
    };
  }

  /** Back to the neutral pose. */
  reset(): void {
    for (const b of this.all) {
      const n = this.neutral.get(b)!;
      b.position.copy(n.pos);
      b.quaternion.copy(n.quat);
    }
    this.model.updateMatrixWorld(true);
  }

  /** Where each foot is at `phase` (0: the left heel strikes). */
  footPose(
    spec: GaitSpec,
    leg: number,
    phase: number,
    travel: Vector3,
    stanceTravel: number,
    out: FootPose,
  ): FootPose {
    const L = this.legs[leg]!;
    const side = leg === 0 ? 1 : -1;
    const local = wrap01(phase - leg * 0.5);
    // The foot's lateral line and its flat-ankle point at the start of stance (ahead) and end.
    const lateral = new Vector3(side * spec.stanceWidth, 0, 0);
    const restY = L.restAnkle.y;
    const flatAt = (u: number) =>
      new Vector3()
        .copy(travel)
        .multiplyScalar(spec.plantCentre + (0.5 - u) * stanceTravel)
        .add(lateral)
        .setY(restY);
    const toeOutYaw = side * spec.toeOut;
    if (local < spec.duty) {
      const u = local / spec.duty;
      const flat = flatAt(u);
      if (u < spec.flatAt) {
        // Heel (or, going backwards, toe) contact rolling flat.
        const k = ease(u / spec.flatAt);
        const pitch = spec.heelStrike * (1 - k);
        out.ankle.copy(this.pivoted(flat, pitch > 0 ? L.heel : L.ball, pitch, toeOutYaw));
        out.pitch = pitch;
      } else if (u < spec.heelOffAt) {
        out.ankle.copy(flat);
        out.pitch = 0;
      } else {
        const k = ease((u - spec.heelOffAt) / (1 - spec.heelOffAt));
        const pitch = -spec.toeOff * k;
        out.ankle.copy(this.pivoted(flat, pitch < 0 ? L.ball : L.heel, pitch, toeOutYaw));
        out.pitch = pitch;
      }
      out.planted = true;
      out.pole = null;
      return out;
    }
    // Swing: from where the toe left to where the heel lands.
    const s = (local - spec.duty) / (1 - spec.duty);
    this.pathSwing(spec, leg, s, travel, stanceTravel, out);
    if (spec.swingKnee !== undefined && spec.direction === 'FORWARD') {
      this.recoverySwing(spec, leg, s, travel, stanceTravel, out);
    }
    return out;
  }

  /** The swing's ankle path, from where the toe left to where the heel lands (0 ≤ s ≤ 1). */
  private pathSwing(
    spec: GaitSpec,
    leg: number,
    s: number,
    travel: Vector3,
    stanceTravel: number,
    out: FootPose,
  ): void {
    const L = this.legs[leg]!;
    const side = leg === 0 ? 1 : -1;
    const lateral = new Vector3(side * spec.stanceWidth, 0, 0);
    const restY = L.restAnkle.y;
    const flatAt = (u: number) =>
      new Vector3()
        .copy(travel)
        .multiplyScalar(spec.plantCentre + (0.5 - u) * stanceTravel)
        .add(lateral)
        .setY(restY);
    const toeOutYaw = side * spec.toeOut;
    const start = this.pivoted(
      flatAt(1),
      -spec.toeOff < 0 ? L.ball : L.heel,
      -spec.toeOff,
      toeOutYaw,
    );
    const end = this.pivoted(
      flatAt(0),
      spec.heelStrike > 0 ? L.heel : L.ball,
      spec.heelStrike,
      toeOutYaw,
    );
    // The foot comes through late when the heel folds up behind first (a run).
    // It lands already moving back with the ground (most of the way to ground speed), so a
    // planted heel does not skid forward on its first frame down.
    const shape = 1 + spec.heelKick * 0.8;
    const span = end.clone().sub(start).dot(travel);
    const ground = (stanceTravel * (1 - spec.duty)) / spec.duty;
    const match = span > 1e-6 ? (-LANDING_MATCH * ground) / span : 0;
    // And it leaves the same way, toe peeling off rather than kicking forward.
    const along = easeInto(Math.pow(s, shape), match / shape) + match * launch(s);
    out.ankle.lerpVectors(start, end, along);
    // Clearance peaks early in the swing; the fold lifts the heel behind further.
    // On the way down the foot stays up a little longer, then drops: it comes the last few
    // centimetres once it is already moving back with the ground, as a runner's foot retracts
    // before the strike (#231).
    const lift = Math.pow(
      Math.max(0, Math.sin(Math.PI * s * (1.3 - 0.3 * s))),
      lerp(1, LANDING_DROP, ease((s - 0.4) / 0.3)),
    );
    const fold = spec.heelKick * Math.sin(Math.PI * Math.min(1, s * 1.6)) * (1 - s);
    out.ankle.y += (spec.swingLift + fold * 0.22) * lift;
    out.ankle.addScaledVector(travel, -fold * 0.1);
    // Toes down as the foot leaves, level mid-swing, up for the strike.
    out.pitch = lerp(-spec.toeOff, spec.heelStrike, ease((s - 0.15) / 0.75));
    out.planted = false;
    out.pole = null;
  }

  /**
   * A runner's swing leg (#231): the path's ankle, re-made from the thigh and knee angles that
   * reach it, each with a bump added that is zero (and flat) at toe-off and at the landing, so
   * both ends, and the feet's speed there, stay the path's. The knee's bump peaks early: the heel
   * folds up behind. The thigh's peaks later: the knee drives forward and up, then the shin
   * unfolds to land on the path's soft knee. Needs the pelvis placed (the hip joint's position).
   */
  private recoverySwing(
    spec: GaitSpec,
    leg: number,
    s: number,
    travel: Vector3,
    stanceTravel: number,
    out: FootPose,
  ): void {
    const L = this.legs[leg]!;
    const hip = L.bones[0].getWorldPosition(new Vector3());
    const angles = (ankle: Vector3) => {
      const d = ankle.clone().sub(hip);
      const ahead = d.dot(travel);
      const down = -d.y;
      const r = Math.min(L.l1 + L.l2 - 1e-6, Math.hypot(ahead, down));
      const cosKnee = (L.l1 * L.l1 + L.l2 * L.l2 - r * r) / (2 * L.l1 * L.l2);
      const knee = Math.PI - Math.acos(Math.min(1, Math.max(-1, cosKnee)));
      const cosHip = (L.l1 * L.l1 + r * r - L.l2 * L.l2) / (2 * L.l1 * r);
      // Thigh forward of straight down; the knee bends forward of the hip-to-ankle line.
      const thigh = Math.atan2(ahead, down) + Math.acos(Math.min(1, Math.max(-1, cosHip)));
      return { knee, thigh };
    };
    // Near toe-off and the landing the leg follows the path (so it leaves and lands as the
    // path does); between, it eases from the one's angles to the other's, and the bumps top
    // that up to the spec where they peak.
    const at = (t: number) => {
      const p: FootPose = { ankle: new Vector3(), pitch: 0, planted: false, pole: null };
      this.pathSwing(spec, leg, t, travel, stanceTravel, p);
      return angles(p.ankle);
    };
    const a0 = at(0);
    const a1 = at(1);
    // The thigh starts forward as soon as the toe leaves (hip flexion leads the swing); the knee
    // eases from one end to the other.
    const base = (k: 'knee' | 'thigh', t: number) =>
      lerp(a0[k], a1[k], ease(k === 'thigh' ? t / THIGH_ARRIVES : t));
    const KNEE_PEAK = 0.38;
    const KNEE_HOLD = 0.55;
    const HIP_PEAK = 0.62;
    const kneeAdd = Math.max(
      0,
      (spec.swingKnee ?? 0) - Math.max(base('knee', KNEE_PEAK), base('knee', KNEE_HOLD)),
    );
    const hipAdd = Math.max(0, (spec.swingHip ?? 0) - base('thigh', HIP_PEAK));
    const own = angles(out.ankle);
    const w = ease(s / SWING_EDGE) * ease((1 - s) / LANDING_EDGE);
    // The knee folds by KNEE_PEAK and stays folded while the thigh drives (to KNEE_HOLD), then
    // the shin unfolds to land.
    const fold = s < KNEE_PEAK ? ease(s / KNEE_PEAK) : 1 - ease((s - KNEE_HOLD) / (1 - KNEE_HOLD));
    const knee = Math.max(0.02, lerp(own.knee, base('knee', s) + kneeAdd * fold, w));
    const thigh = lerp(own.thigh, base('thigh', s) + hipAdd * bump(s, HIP_PEAK), w);
    // Forward kinematics in the plane of the travel, keeping the path's sideways line.
    const shin = thigh - knee;
    const ahead = L.l1 * Math.sin(thigh) + L.l2 * Math.sin(shin);
    const down = L.l1 * Math.cos(thigh) + L.l2 * Math.cos(shin);
    const side = out.ankle.clone().sub(hip);
    side.addScaledVector(travel, -side.dot(travel)).setY(0);
    out.ankle
      .copy(hip)
      .add(side)
      .addScaledVector(travel, ahead)
      .setY(hip.y - down);
    // The knee lies along the thigh: the IK must bend it there, not flip it behind.
    out.pole = travel.clone().multiplyScalar(Math.sin(thigh)).setY(-Math.cos(thigh));
    // The foot hangs from the folded shin, toes down, as the heel comes up early in the swing;
    // by the landing it is back to the path's (toes up for the heel to strike).
    out.pitch -= Math.max(0, knee - own.knee) * 0.35 * (1 - ease((s - 0.3) / 0.35));
  }

  /** The ankle that puts a sole point (`offset` from the ankle, flat) on the ground there. */
  private pivoted(flatAnkle: Vector3, offset: Vector3, pitch: number, yaw: number): Vector3 {
    const r = footRotation(pitch, yaw);
    const contact = offset.clone().applyAxisAngle(Y, yaw).add(flatAnkle);
    return contact.sub(offset.clone().applyQuaternion(r));
  }

  /** How far the hips must drop (beyond the spec) so no leg over-reaches at `phase`. */
  private overreach(spec: GaitSpec, phase: number, travel: Vector3, stanceTravel: number): number {
    this.pose(spec, phase, travel, stanceTravel, 0, false);
    let drop = 0;
    const foot: FootPose = { ankle: new Vector3(), pitch: 0, planted: false, pole: null };
    this.legs.forEach((L, i) => {
      this.footPose(spec, i, phase, travel, stanceTravel, foot);
      // A swinging foot may fall short of its path (the knee straightens a moment early), and
      // so may a run's toe in the last moment it peels off far behind: the hips do not drop
      // for it (a sprinter's hips stay level as the leg extends).
      if (!foot.planted) return;
      if (spec.duty < 0.5 && wrap01(phase - i * 0.5) / spec.duty > TOE_PEEL) return;
      const hip = L.bones[0].getWorldPosition(new Vector3());
      // A walk lands on a near-straight knee; a run keeps it soft (about 20°).
      const reach = (L.l1 + L.l2) * (spec.duty >= 0.5 ? 0.995 : 0.985);
      const dx = foot.ankle.x - hip.x;
      const dz = foot.ankle.z - hip.z;
      const flat = dx * dx + dz * dz;
      const maxHeight = foot.ankle.y + Math.sqrt(Math.max(0, reach * reach - flat));
      drop = Math.max(drop, hip.y - maxHeight);
    });
    this.reset();
    return drop;
  }

  /** Pose the model at `phase`. With `legs` false, only the pelvis is placed. */
  private pose(
    spec: GaitSpec,
    phase: number,
    travel: Vector3,
    stanceTravel: number,
    extraDrop: number,
    legs = true,
  ): void {
    this.reset();
    const tau = 2 * Math.PI;
    const mid = spec.duty / 2; // the left foot's mid-stance
    // Walks vault over a straight-ish leg (high at mid-stance); runs compress (low there).
    const walking = spec.duty >= 0.5;
    const bob = spec.bob * Math.cos(2 * tau * (phase - mid)) * (walking ? 1 : -1);
    const sway = spec.sway * Math.cos(tau * (phase - mid));
    // The left hip is forward as the left heel strikes (phase 0).
    const pelvisYaw = -spec.pelvisYaw * Math.cos(tau * phase);
    const pelvisRoll = spec.pelvisRoll * Math.cos(tau * (phase - mid));
    const chestYaw = spec.chestYaw * Math.cos(tau * phase);

    // Pelvis: placed and turned in model space.
    const hips = this.hips;
    const hipPos = this.restHip
      .clone()
      .add(new Vector3(sway, bob - spec.pelvisDrop - extraDrop, 0));
    setWorldPosition(hips, hipPos);
    const leanHips = spec.lean * 0.3;
    setWorldQuaternion(
      hips,
      worldTurn(pelvisYaw, pelvisRoll, leanHips).multiply(this.neutralWorld.get(hips)!.clone()),
    );
    hips.updateMatrixWorld(true);
    for (const r of this.riders) {
      setWorldPosition(r, this.riderInHips.get(r)!.clone().applyMatrix4(hips.matrixWorld));
      r.updateMatrixWorld(true);
    }

    // Spine: lean spread up the back, the turn handed from the pelvis to the chest.
    const spine = this.bones.spine.map((n) => bone(this.model, n));
    spine.forEach((b, i) => {
      const k = (i + 1) / spine.length;
      const yaw = lerp(pelvisYaw, chestYaw, k);
      const roll = pelvisRoll * (1 - k) * -0.6;
      const lean = leanHips + (spec.lean - leanHips) * k;
      setWorldQuaternion(b, worldTurn(yaw, roll, lean).multiply(this.neutralWorld.get(b)!.clone()));
      b.updateMatrixWorld(true);
    });
    // Neck and head stay level and look ahead.
    const neck = bone(this.model, this.bones.neck);
    const head = bone(this.model, this.bones.head);
    setWorldQuaternion(
      neck,
      worldTurn(chestYaw * 0.4, 0, spec.lean * 0.4).multiply(this.neutralWorld.get(neck)!.clone()),
    );
    neck.updateMatrixWorld(true);
    setWorldQuaternion(
      head,
      worldTurn(0, 0, spec.lean * 0.15 - 0.03).multiply(this.neutralWorld.get(head)!.clone()),
    );
    head.updateMatrixWorld(true);

    this.poseArms(spec, phase, chestYaw);
    if (!legs) return;
    const foot: FootPose = { ankle: new Vector3(), pitch: 0, planted: false, pole: null };
    this.legs.forEach((L, i) => {
      this.footPose(spec, i, phase, travel, stanceTravel, foot);
      this.solveLeg(L, foot, i === 0 ? 1 : -1, pelvisYaw, spec.toeOut);
    });
  }

  private poseArms(spec: GaitSpec, phase: number, chestYaw: number): void {
    const tau = 2 * Math.PI;
    // The arms lag the legs a little.
    const armPhase = phase - 0.04;
    const chestTurn = new Quaternion().setFromAxisAngle(Y, chestYaw);
    const lateral = X.clone().applyQuaternion(chestTurn);
    this.bones.arms.forEach(([upperName, lowerName, handName], i) => {
      const side = i === 0 ? 1 : -1;
      // The right arm comes forward with the left leg (phase 0), and the left with the right.
      const swing = spec.armSwing * Math.cos(tau * armPhase) * (i === 0 ? -1 : 1) + spec.armCarry;
      const forward = Math.max(0, swing / Math.max(1e-6, spec.armSwing + spec.armCarry));
      const upper = bone(this.model, upperName);
      const lower = bone(this.model, lowerName);
      const hand = bone(this.model, handName);
      // Out from the body, then swung about the chest's lateral axis (negative: forward), and
      // across the body a little as it comes forward.
      rotateWorld(upper, Z.clone().applyQuaternion(chestTurn), side * spec.armSpread);
      rotateWorld(upper, lateral, -swing);
      rotateWorld(upper, Y, -side * spec.armCross * forward);
      upper.updateMatrixWorld(true);
      // The elbow bends about the upper arm's own hinge (its lateral axis after the swing).
      const hinge = lateral
        .clone()
        .applyQuaternion(new Quaternion().setFromAxisAngle(lateral, -swing));
      rotateWorld(lower, hinge, -(spec.elbow + spec.elbowSwing * forward));
      lower.updateMatrixWorld(true);
      // Thumb leading: forwards on a hanging arm, up on a bent one (palm towards the body).
      this.leadThumb(i, lower, hand);
      this.curlFingers(i, spec.fingerCurl);
    });
  }

  /** The hand's palm normal and its thumb-side direction, from its finger bones. */
  private handFrame(side: number): { palm: Vector3; thumbward: Vector3; along: Vector3 } | null {
    const chains = this.bones.fingers[side] ?? [];
    const at = (n: string | undefined) => {
      const b = n ? this.model.getObjectByName(PropertyBinding.sanitizeNodeName(n)) : undefined;
      return b ? b.getWorldPosition(new Vector3()) : null;
    };
    const hand = at(this.bones.arms[side]![2]);
    const index = at(chains[0]?.[0]);
    const middle = at(chains[1]?.[0]);
    const pinky = at(chains[chains.length - 1]?.[0]);
    const thumb = at(this.bones.thumbs?.[side]);
    if (!hand || !index || !middle || !pinky) return null;
    const along = middle.clone().sub(hand).normalize();
    const thumbward = index.clone().sub(pinky);
    thumbward.addScaledVector(along, -thumbward.dot(along)).normalize();
    const palm = new Vector3().crossVectors(along, thumbward).normalize();
    // The thumb sits on the palm's side of the hand.
    if (thumb && palm.dot(thumb.sub(hand)) < 0) palm.negate();
    return { palm, thumbward, along };
  }

  /** Twist the forearm about its length so the thumb side faces forward and up. */
  private leadThumb(side: number, lower: Bone, hand: Bone): void {
    lower.updateMatrixWorld(true);
    const frame = this.handFrame(side);
    if (!frame) return;
    const elbow = lower.getWorldPosition(new Vector3());
    const axis = hand.getWorldPosition(new Vector3()).sub(elbow).normalize();
    const want = new Vector3(0, 1, 1);
    want.addScaledVector(axis, -want.dot(axis));
    if (want.lengthSq() < 1e-6) return;
    want.normalize();
    const have = frame.thumbward
      .clone()
      .addScaledVector(axis, -frame.thumbward.dot(axis))
      .normalize();
    const angle = Math.atan2(new Vector3().crossVectors(have, want).dot(axis), have.dot(want));
    // Half in the forearm, half at the wrist, as the radius rolls over the ulna.
    rotateWorld(lower, axis, angle * 0.6);
    lower.updateMatrixWorld(true);
    rotateWorld(hand, axis, angle * 0.4);
    hand.updateMatrixWorld(true);
  }

  private curlFingers(side: number, amount: number): void {
    if (amount <= 0) return;
    const frame = this.handFrame(side);
    if (!frame) return;
    const chains = this.bones.fingers[side] ?? [];
    chains.forEach((chain, finger) => {
      const bones = chain
        .map((n) => this.model.getObjectByName(PropertyBinding.sanitizeNodeName(n)))
        .filter((b): b is Bone => !!b && (b as Bone).isBone);
      // Every knuckle bends about the same axis, across the hand: towards the palm. A relaxed
      // hand bends most at the knuckles and less at the middle joints (more at the middle
      // reads as a claw), and the curl cascades from the index to the little finger.
      const axis = new Vector3().crossVectors(frame.along, frame.palm).normalize();
      const cascade = 0.85 + 0.1 * finger;
      bones.forEach((b, j) => {
        if (j === bones.length - 1) return;
        rotateWorld(b, axis, amount * cascade * (j === 0 ? 0.75 : 0.4));
        b.updateMatrixWorld(true);
      });
    });
  }

  private solveLeg(
    L: GaitBuilder['legs'][number],
    foot: FootPose,
    side: number,
    pelvisYaw: number,
    toeOut: number,
  ): void {
    const [thigh, shin, ankleBone] = L.bones;
    const hip = thigh.getWorldPosition(new Vector3());
    const knee = shin.getWorldPosition(new Vector3());
    const ankle = ankleBone.getWorldPosition(new Vector3());
    // Knees point forward (with the pelvis), a touch out.
    const pole =
      foot.pole?.clone().normalize() ??
      new Vector3(side * 0.12, 0, 1).applyAxisAngle(Y, pelvisYaw * 0.7).normalize();
    const kneeTo = new Vector3();
    const ankleTo = new Vector3();
    solveTwoBone(hip, L.l1, L.l2, foot.ankle, pole, kneeTo, ankleTo);
    aimBone(thigh, hip, knee, kneeTo);
    shin.getWorldPosition(knee);
    ankleBone.getWorldPosition(ankle);
    aimBone(shin, knee, ankle, ankleTo);
    // The foot: its flat orientation, pitched and turned out.
    const flat = this.neutralWorld.get(ankleBone)!.clone();
    setWorldQuaternion(ankleBone, footRotation(foot.pitch, side * toeOut).multiply(flat));
    ankleBone.updateMatrixWorld(true);
  }
}

/** A foot's turn: out by `yaw` about up, then pitched about its lateral axis (toes up: +). */
function footRotation(pitch: number, yaw: number): Quaternion {
  const turn = new Quaternion().setFromAxisAngle(Y, yaw);
  const lateral = X.clone().applyQuaternion(turn);
  return new Quaternion().setFromAxisAngle(lateral, -pitch).multiply(turn);
}

/** Model-space turn: yaw about up, roll about forward, lean (forward: +) about lateral. */
function worldTurn(yaw: number, roll: number, lean: number): Quaternion {
  const q = new Quaternion().setFromAxisAngle(Y, yaw);
  q.multiply(new Quaternion().setFromAxisAngle(Z, roll));
  q.multiply(new Quaternion().setFromAxisAngle(X, lean));
  return q;
}

function travelVector(direction: GaitDirection): Vector3 {
  switch (direction) {
    case 'FORWARD':
      return Z.clone();
    case 'BACKWARD':
      return Z.clone().negate();
    case 'LEFT':
      return X.clone();
    case 'RIGHT':
      return X.clone().negate();
  }
}

function isDescendant(b: Object3D, ancestor: Object3D): boolean {
  for (let p = b.parent; p; p = p.parent) if (p === ancestor) return true;
  return false;
}

const scratchQ = new Quaternion();

function setWorldQuaternion(b: Object3D, world: Quaternion): void {
  if (b.parent) {
    b.parent.updateMatrixWorld(true);
    b.parent.getWorldQuaternion(scratchQ).invert();
    b.quaternion.copy(scratchQ.multiply(world));
  } else {
    b.quaternion.copy(world);
  }
}

function setWorldPosition(b: Object3D, world: Vector3): void {
  if (b.parent) {
    b.parent.updateMatrixWorld(true);
    b.position.copy(b.parent.worldToLocal(world.clone()));
  } else {
    b.position.copy(world);
  }
}

function rotateWorld(b: Object3D, axis: Vector3, angle: number): void {
  if (angle === 0) return;
  const w = b.getWorldQuaternion(new Quaternion());
  setWorldQuaternion(b, new Quaternion().setFromAxisAngle(axis, angle).multiply(w));
}

/**
 * Pose `model` at the first frame of `clip`, held. Returns the cleanup (stopping the action puts
 * the bones back, so read the pose first).
 */
function poseAtStart(model: Object3D, clip: AnimationClip): () => void {
  const mixer = new AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  mixer.setTime(0);
  return () => {
    action.stop();
    mixer.uncacheRoot(model);
  };
}

/** Build the named gaits for a model (see `GaitBuilder`). */
export function buildGaitClips(
  model: Object3D,
  specs: readonly GaitSpec[],
  options: ConstructorParameters<typeof GaitBuilder>[2] & { bones?: GaitBones },
): AnimationClip[] {
  const builder = new GaitBuilder(model, options.bones ?? QUATERNIUS_GAIT_BONES, options);
  const clips = specs.map((s) => builder.build(s));
  builder.dispose();
  return clips;
}
