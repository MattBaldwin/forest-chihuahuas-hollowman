import {
  BufferAttribute,
  type BufferGeometry,
  Matrix4,
  type Mesh,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { aimBone, solveTwoBone } from '../../characters/ik';
import { onOneJoint } from './one-joint';

interface Leg {
  /** Joints from the hip (or shoulder) down; the last carries the foot. */
  joints: readonly [string, string, string];
  /** When it lands, as a fraction of the stride. */
  lands: number;
  /** How high it is carried, and how far the foot trails as it is (radians). */
  lift: number;
  trail: number;
  /** Which way its middle joint points: forward (1) or back (-1). */
  bends: 1 | -1;
  /** Hangs in the air near the end of its swing, then drops (0..1). */
  hitch?: number;
  /** Its steps are set this much further forward than under the hip (metres). */
  ahead?: number;
  /** And this much further out, as it goes (metres). */
  wide?: number;
  /** From ankle to toes: a foot that trails is carried this much higher, so its toes only scrape. */
  toes?: number;
}
interface Gait {
  /** Ground covered by a stride, as the model is modelled, and the share of it each foot stands. */
  length: number;
  duty: number;
  legs: readonly Leg[];
  /** The trunk, and what rides on it: joint, then turns about x, y and z (radians). */
  trunk: string;
  drop: number;
  turns: (phase: number, strides: number) => Record<string, readonly [number, number, number]>;
  /** Side to side, up and down (metres). */
  shift: (phase: number) => readonly [number, number];
}

const TAU = Math.PI * 2;
const wave = (phase: number, at = 0) => Math.cos(TAU * (phase - at));
/** Once a stride, a start: up at once at `at`, and slowly down over `long` of the stride. */
const jerk = (phase: number, at: number, long: number) => {
  const d = (phase - at + 1) % 1;
  return d < long ? Math.sin(Math.PI * (d / long) ** 0.42) : 0;
};

/** When in a stride the head is snatched back, and how far it had sunk by then: never the same twice running. */
const snatch = (stride: number) => {
  const any = (k: number) => Math.abs(Math.sin((stride + 1) * k) * 43758.5453) % 1;
  return { at: stride + 0.12 + 0.62 * any(12.9898), deep: 0.68 + 0.32 * any(78.233) };
};
/** How far over the late head has sunk: 0 to 1 until it is snatched back past 0, and then again. */
const loll = (strides: number) => {
  let n = Math.floor(strides);
  if (strides < snatch(n).at) n--;
  const [was, next] = [snatch(n), snatch(n + 1)];
  const d = strides - was.at;
  if (d < 0.105) return was.deep - (was.deep + 0.35) * smooth(d / 0.105);
  if (d < 0.25) return -0.35 * (1 - smooth((d - 0.105) / 0.145));
  return next.deep * smooth((d - 0.25) / (next.at - was.at - 0.25)) ** 1.3;
};

const GAITS: Record<'standing' | 'guardian', Gait> = {
  // A walk that has forgotten how. The boot goes out, hangs, and drops; the body falls on to it with
  // a start that ends in the head; the bare foot scrapes after it. The arms just hang.
  standing: {
    length: 0.86,
    duty: 0.62,
    trunk: 'hips',
    drop: 0.03,
    legs: [
      {
        joints: ['thigh.l', 'shin.l', 'foot.l'],
        lands: 0,
        lift: 0.1,
        trail: 0.4,
        bends: 1,
        hitch: 1,
      },
      {
        joints: ['thigh.r', 'shin.r', 'foot.r'],
        lands: 0.6,
        lift: 0.004,
        trail: 0.62,
        bends: 1,
        toes: 0.115,
      },
    ],
    shift: (t) => [
      0.045 * wave(t, 0.26),
      0.012 * wave(t, 0.8) - 0.03 * jerk(t, 0, 0.3) + 0.01 * jerk(t, 0.6, 0.25),
    ],
    turns: (t, strides) => {
      const fall = jerk(t, 0, 0.36);
      const after = jerk(t, 0.05, 0.4);
      // What is wrong with it: the head is always late. It lolls further over all through the stride,
      // and then it is snatched upright, too far, at no moment one could learn, and starts to sink again.
      const l = loll(strides);
      return {
        hips: [0.05 * fall, -0.14 * wave(t), 0.08 * wave(t, 0.26)],
        belly: [0.08 * after, 0.12 * wave(t, 0.06), -0.11 * wave(t, 0.33)],
        // The chest comes round after the hips have gone, and tips the other way.
        chest: [0.1 * after + 0.03 * wave(2 * t, 0.3), 0.2 * wave(t, 0.12), -0.1 * wave(t, 0.4)],
        neck: [0.12 * l, 0.05 * l, 0.16 * l],
        head: [0.2 * l, 0.16 * l, 0.5 * l],
        // The arms are dead weight: each part is swung by the one above it, and late. One hangs from
        // a stiff elbow and hardly gets going; the other flies out behind and is flung forward by the fall, its elbow giving.
        'arm.l': [
          -0.1 + 0.15 * wave(t, 0.12) - 0.07 * after,
          0.05 * wave(t, 0.2),
          0.07 + 0.05 * wave(t, 0.45),
        ],
        'arm.r': [
          0.27 - 0.28 * wave(t, 0.26) - 0.06 * jerk(t, 0.08, 0.3) + 0.06 * wave(2 * t, 0.4),
          0,
          0.07 * wave(t, 0.44) - 0.06,
        ],
        'fore.l': [-0.3 + 0.13 * wave(t, 0.24) - 0.08 * after, 0, 0],
        'fore.r': [-0.36 - 0.32 * wave(t, 0.4), 0, 0.06 * wave(t, 0.54)],
        'hand.l': [0.2 + 0.18 * wave(t, 0.36), 0, 0.06 * wave(t, 0.5)],
        'hand.r': [-0.3 * wave(t, 0.52), 0, 0.12 * wave(t, 0.6)],
      };
    },
  },
  // A trot: diagonal pairs. Chest and rump turn against each other with the legs they carry, the back
  // sinks as a pair lands, and what is loose comes late: the head by half a beat, then ears and tail.
  guardian: {
    length: 0.31,
    duty: 0.41,
    trunk: 'body',
    drop: 0.004,
    legs: [
      {
        joints: ['arm.l', 'fore.l', 'paw.l'],
        lands: 0,
        lift: 0.036,
        trail: 1.25,
        bends: -1,
        wide: 0.006,
      },
      {
        joints: ['arm.r', 'fore.r', 'paw.r'],
        lands: 0.5,
        lift: 0.036,
        trail: 1.25,
        bends: -1,
        wide: 0.006,
      },
      {
        joints: ['thigh.l', 'shin.l', 'foot.l'],
        lands: 0.5,
        lift: 0.015,
        trail: 0.5,
        bends: 1,
        ahead: 0.009,
      },
      {
        joints: ['thigh.r', 'shin.r', 'foot.r'],
        lands: 0,
        lift: 0.015,
        trail: 0.5,
        bends: 1,
        ahead: 0.009,
      },
    ],
    // It gives as a pair takes the weight, and is thrown up again: all four are clear for a moment.
    shift: (t) => [
      0.006 * wave(t, 0.22),
      0.0022 * wave(2 * t, 0.9) + 0.001 - 0.0052 * jerk((2 * t) % 1, 0.02, 0.6),
    ],
    turns: (t) => ({
      // (The back gives: chest and rump nod against each other as a pair lands.)
      body: [0.035 * wave(2 * t, 0.5), 0, 0.03 * wave(t, 0.22)],
      chest: [0.068 * wave(2 * t, 0.7), -0.1 * wave(t), 0.1 * wave(t, 0.2)],
      rump: [-0.1 * wave(2 * t, 0.6), 0.13 * wave(t, 0.02), -0.13 * wave(t, 0.24)],
      neck: [0.03 * wave(2 * t, 1.12), 0.05 * wave(t, 0.04), -0.06 * wave(t, 0.24)],
      head: [-0.075 * wave(2 * t, 1.24), 0.045 * wave(t, 0.08), -0.05 * wave(t, 0.3)],
      'ear.l': [-0.1 + 0.13 * wave(2 * t, 1.46), 0, 0.05 * wave(2 * t, 1.5)],
      'ear.r': [-0.1 + 0.13 * wave(2 * t, 1.5), 0, -0.05 * wave(2 * t, 1.54)],
      'eartip.l': [-0.06 + 0.2 * wave(2 * t, 1.64), 0, 0.05 * wave(2 * t, 1.66)],
      'eartip.r': [-0.06 + 0.2 * wave(2 * t, 1.68), 0, -0.05 * wave(2 * t, 1.7)],
      tail: [0.09 * wave(2 * t, 0.85), -0.06 * wave(t, 0.12), 0.1 * wave(t, 0.32)],
      brush: [0.09 * wave(2 * t, 1.02), 0, 0.1 * wave(t, 0.42)],
      plume: [0.11 * wave(2 * t, 1.18), 0, 0.12 * wave(t, 0.52)],
      tip: [0.14 * wave(2 * t, 1.34), 0, 0.13 * wave(t, 0.62)],
    }),
  },
};

/** Where a walking figure stands in the world, and how big it is. */
export interface Place {
  x: number;
  z: number;
  yaw: number;
  size: number;
}
type Turns = Record<string, readonly [number, number, number]>;

/**
 * What a guardian does with its face whether it stands or trots, by the clock: it blinks, flicks an
 * ear, and now and then looks aside. Always the same at the same second, so a recording repeats.
 */
export function idle(seconds: number): { blink: number; turns: Turns } {
  const every = (period: number, at: number, long: number) => {
    const d = (seconds - at + 100 * period) % period;
    return d < long ? Math.sin((Math.PI * d) / long) : 0;
  };
  const flick = every(4.7, 1.1, 0.2) + 0.7 * every(4.7, 1.34, 0.17);
  const other = every(7.9, 3.0, 0.22);
  const held = (seconds + 600) % 6.1;
  const look = smoothstep(held, 2.0, 2.35) * smoothstep(held, 3.5, 3.1);
  return {
    blink: Math.min(1, 1.5 * Math.max(every(3.3, 0.8, 0.17), every(8.3, 2.35, 0.16))),
    turns: {
      neck: [0, -0.12 * look, 0],
      head: [0.03 * look, -0.22 * look, 0.05 * look],
      'ear.l': [-0.1 * flick, 0.26 * flick, -0.16 * flick],
      'eartip.l': [-0.16 * flick, 0.12 * flick, 0],
      'ear.r': [-0.1 * other, -0.26 * other, 0.16 * other],
      'eartip.r': [-0.16 * other, -0.12 * other, 0],
    },
  };
}

/** How high the ground lies under a point, against the ground under the figure's own middle. */
export type Ground = (x: number, z: number) => number;
const FLAT: Ground = () => 0;

const smooth = (t: number) => t * t * (3 - 2 * t);
const smoothstep = (v: number, a: number, b: number) =>
  smooth(Math.min(1, Math.max(0, (v - a) / (b - a))));

/** How long since the last picture (seconds), and which way whoever watches is, from straight ahead. */
export interface Moment {
  passed: number;
  watcher: number;
}

/**
 * A body has weight: it follows its own speed and heading as if on a spring, a little late and a
 * little past. The difference is what is seen: held back at a start, carried on and back at a stop.
 */
class Weight {
  private at = NaN;
  private rate = 0;
  private readonly stiff: number;
  private readonly damp: number;
  constructor(stiff: number, damp: number) {
    this.stiff = stiff;
    this.damp = damp;
  }
  /** How far `to` is ahead of the body now. */
  behind(to: number, passed: number): number {
    if (Number.isNaN(this.at)) this.at = to;
    for (let left = passed; left > 1e-6; left -= 0.005) {
      const dt = Math.min(left, 0.005);
      this.rate += (this.stiff * (to - this.at) - this.damp * this.rate) * dt;
      this.at += this.rate * dt;
    }
    return to - this.at;
  }
}

/** A foot in the world: where it last stood, and whether it is in the air. */
interface Hold {
  x: number;
  z: number;
  up: boolean;
}

/**
 * Moves a figure that has joints (#326) through its gait. The skin is worked out here and not on the
 * graphics card: it only runs while a figure walks, and one that stands still keeps its plain model
 * and shares the plain material's shader.
 */
export class Stride {
  private readonly gait: Gait;
  private readonly root = new Object3D();
  private readonly joints: Object3D[];
  private readonly rest: Vector3[];
  private readonly names: string[];
  private readonly matrices: Matrix4[];
  private readonly from: BufferGeometry;
  private readonly to: BufferGeometry;
  /** How far each foot is off the ground now. */
  private readonly lifts: number[] = [];
  private readonly holds: Hold[] = [];
  private readonly air: { x: number; z: number }[] = [];
  private last: (Place & { strides: number }) | null = null;
  private readonly speed = new Weight(150, 10);
  private readonly heading = new Weight(130, 15);
  /** Seconds since it stopped, or -1 while it goes. */
  private stopped = 99;

  constructor(kind: 'standing' | 'guardian', body: Mesh, shape: BufferGeometry) {
    const { joints, rest } = shape.userData as { joints: string[]; rest: number[][] };
    if (!rest.length) throw new Error(`The ${kind} figure has no joints`);
    this.gait = GAITS[kind];
    this.names = joints;
    this.rest = rest.map(([, x, y, z]) => new Vector3(x, y, z));
    this.joints = joints.map(() => new Object3D());
    rest.forEach(([parent], i) => {
      const up = parent! < 0 ? this.root : this.joints[parent!]!;
      up.add(this.joints[i]!);
    });
    this.matrices = joints.map(() => new Matrix4());
    this.from = shape;
    this.to = onOneJoint(shape);
    for (const name of ['position', 'normal'])
      this.to.setAttribute(
        name,
        new BufferAttribute(new Float32Array(shape.getAttribute(name).count * 3), 3),
      );
    body.geometry = this.to;
  }

  private at(name: string): number {
    const i = this.names.indexOf(name);
    if (i < 0) throw new Error(`No joint ${name}`);
    return i;
  }

  /** `strides`: how many it has taken; the fraction says where in the next one it is. */
  pose(strides: number, ground = FLAT): void {
    const { gait, joints } = this;
    const t = strides - Math.floor(strides);
    this.stand();
    const [side, rise] = gait.shift(t);
    const trunk = joints[this.at(gait.trunk)]!;
    trunk.position.x += side;
    trunk.position.y += rise - gait.drop;
    for (const [name, turn] of Object.entries(gait.turns(t, strides)))
      joints[this.at(name)]!.rotation.set(...turn);
    this.lean(ground);
    this.root.updateMatrixWorld(true);
    gait.legs.forEach((leg, i) => (this.lifts[i] = this.step(leg, t, ground)));
    this.settle();
  }

  /**
   * The same gait for a figure that starts, stops and turns. A foot on the ground stays where it was
   * set in the world, whatever the body does; one in the air heads for where it will be needed when
   * it lands. Call it once a picture, in order. When the figure has stopped, let `strides` run on for
   * one more: the feet then step in under it and are still.
   */
  follow(
    strides: number,
    place: Place,
    ground = FLAT,
    extra: Turns = {},
    { passed, watcher }: Moment = { passed: 0, watcher: 0 },
  ): void {
    const { gait, joints, holds } = this;
    const last = this.last ?? { ...place, strides };
    const past = strides - last.strides;
    // What one stride covers at this speed, in the world, and how far it turns.
    const per = past > 1e-6 ? 1 / past : 0;
    const go = { x: (place.x - last.x) * per, z: (place.z - last.z) * per };
    const turn = (place.yaw - last.yaw) * per;
    const pace = Math.min(1, Math.hypot(go.x, go.z) / (gait.length * place.size));
    const much = Math.max(pace, Math.min(1, Math.abs(turn) * 0.5));
    this.last = { ...place, strides };
    const t = strides - Math.floor(strides);

    this.stand();
    const [side, rise] = gait.shift(t);
    const trunk = joints[this.at(gait.trunk)]!;
    trunk.position.x += side * much;
    trunk.position.y += (rise - gait.drop) * much;
    const turns = gait.turns(t, strides);
    // Its weight: `surge` is 1 at the start of a hard start, -1 at a hard stop.
    const speed = passed ? Math.hypot(place.x - last.x, place.z - last.z) / passed / place.size : 0;
    const surge = Math.max(-1, Math.min(1, this.speed.behind(speed, passed) / 0.45));
    const late = Math.max(-0.4, Math.min(0.4, this.heading.behind(place.yaw, passed)));
    const dip = Math.abs(surge);
    trunk.position.z -= 0.014 * surge;
    trunk.position.y -= 0.009 * dip;
    if (speed > 0.05) this.stopped = -1;
    else if (passed) this.stopped = this.stopped < 0 ? 0 : this.stopped + passed;
    const up = smoothstep(this.stopped, 0.3, 0.55) * smoothstep(this.stopped, 2.2, 1.8);
    const aside = Math.max(-0.7, Math.min(0.7, watcher)) * up;
    // Head first: it goes with the heading, and past it, while the trunk is still turning after.
    const leads: Turns = {
      [gait.trunk]: [0.07 * surge, -0.75 * late, 0],
      chest: [0.1 * dip, 0.35 * late, 0],
      rump: [0, -0.3 * late, 0],
      neck: [0.3 * dip - 0.16 * up, 0.75 * late + 0.4 * aside, 0],
      head: [-0.12 * dip - 0.2 * up, 0.7 * late + 0.6 * aside, 0.12 * aside],
      tail: [-0.2 * surge, -1.1 * late, 0],
      brush: [-0.15 * surge, -0.8 * late, 0],
    };
    const bend = Math.max(-0.35, Math.min(0.35, turn * 0.22)); // it looks into a turn, and bends to it
    for (const name of new Set([
      ...Object.keys(turns),
      ...Object.keys(leads),
      ...Object.keys(extra),
    ])) {
      const [a, b, c] = turns[name] ?? NONE;
      const [d, e, f] = extra[name] ?? NONE;
      const [g, h, i] = leads[name] ?? NONE;
      const into = name === 'chest' ? 0.4 : name === 'neck' || name === 'head' ? 0.7 : 0;
      const away = name === 'rump' ? -0.4 : name === 'tail' ? -0.8 : 0;
      joints[this.at(name)]!.rotation.set(
        a * much + d + g,
        b * much + e + h + bend * (into + away),
        c * much + f + i,
      );
    }
    this.lean(ground);
    this.root.updateMatrixWorld(true);

    gait.legs.forEach((leg, i) => {
      const ankle = this.rest[this.at(leg.joints[2])]!;
      const home = ankle.z + (this.middle(leg) + (leg.ahead ?? 0) - ankle.z) * pace;
      const own = (t - leg.lands + 1) % 1;
      const hold = (holds[i] ??= { ...world(place, ankle.x, ankle.z), up: false });
      const k = (own - gait.duty) / (1 - gait.duty);
      let trail = leg.trail * 0.6 * smoothstep(own / gait.duty, 0.75, 1) * much;
      let lift = 0;
      const next = { x: hold.x, z: hold.z };
      if (k > 0 && past > 0) {
        // Where the body will be when this foot lands, and half a stand's travel further on.
        const left = 1 - own;
        const then = { ...place, yaw: place.yaw + turn * left };
        then.x += go.x * (left + gait.duty / 2);
        then.z += go.z * (left + gait.duty / 2);
        const goal = world(then, ankle.x + Math.sign(ankle.x) * (leg.wide ?? 0) * pace, home);
        const far = Math.hypot(goal.x - hold.x, goal.z - hold.z) / (gait.length * place.size);
        const high = Math.min(1, Math.sqrt(far * 2));
        const on = smooth(k ** 0.8); // quick off the ground, so the leg folds under and not behind
        next.x += (goal.x - hold.x) * on;
        next.z += (goal.z - hold.z) * on;
        lift = leg.lift * high * Math.sin(Math.PI * k ** 0.95);
        trail = leg.trail * high * (0.6 * (1 - on) + 0.75 * Math.sin(Math.PI * k) * (1 - k));
        hold.up = true;
        this.air[i] = next;
      } else if (k > 0 && hold.up) {
        Object.assign(next, this.air[i]);
      } else if (hold.up) {
        // It has landed since the last picture: it stands where it came down.
        Object.assign(hold, this.air[i], { up: false });
        Object.assign(next, this.air[i]);
      }
      const { x, z } = local(place, next.x, next.z);
      const raised = lift + 0.018 * Math.sin(trail);
      this.reach(
        leg,
        target.set(x, ankle.y + raised + this.footing(ground, x, z), z),
        trail - this.pitch(ground, x, z),
      );
      this.lifts[i] = raised;
    });
    this.settle();
  }

  /** Stands as it was modelled, but for these turns: a look over the shoulder, say. */
  hold(turns: Record<string, readonly [number, number, number]>, ground = FLAT): void {
    this.stand();
    for (const [name, turn] of Object.entries(turns))
      this.joints[this.at(name)]!.rotation.set(...turn);
    this.lean(ground);
    this.root.updateMatrixWorld(true);
    this.gait.legs.forEach((leg, i) => {
      const { x, y, z } = this.rest[this.at(leg.joints[2])]!;
      this.reach(leg, target.set(x, y + this.footing(ground, x, z), z), -this.pitch(ground, x, z));
      this.lifts[i] = 0;
    });
    this.settle();
  }

  /** The trunk lies as the ground does under its feet; each leg then finds its own height. */
  private lean(ground: Ground): void {
    const { gait, joints, rest } = this;
    const under = gait.legs.map(({ joints: [, , foot] }) => {
      const { x, z } = rest[this.at(foot)]!;
      return { z, y: ground(x, z) };
    });
    const trunk = joints[this.at(gait.trunk)]!;
    const heights = under.map((p) => p.y);
    // Nearer the lowest foot than the middle of them, or that leg can't reach.
    const middle = heights.reduce((sum, y) => sum + y, 0) / under.length;
    trunk.position.y += 0.35 * middle + 0.65 * Math.min(...heights);
    if (under.length < 4) return;
    const [a, b, c, d] = under as [Spot, Spot, Spot, Spot];
    trunk.rotation.x -= Math.atan2(a.y + b.y - c.y - d.y, a.z + b.z - c.z - d.z);
  }

  private stand(): void {
    const { joints, rest } = this;
    joints.forEach((joint, i) => {
      joint.rotation.set(0, 0, 0);
      joint.position.copy(rest[i]!);
      const up = joints.indexOf(joint.parent!);
      if (up >= 0) joint.position.sub(rest[up]!);
    });
  }

  private settle(): void {
    const { joints, rest } = this;
    joints.forEach((joint, i) => {
      const { x, y, z } = rest[i]!;
      this.matrices[i]!.makeTranslation(-x, -y, -z).premultiply(joint.matrixWorld);
    });
    this.skin();
  }

  /** Both sides of a pair stand differently at rest: their feet travel about the middle of the two. */
  private middle(leg: Leg): number {
    const foot = leg.joints[2];
    const pair = foot.replace(/.$/, (s) => (s === 'l' ? 'r' : 'l'));
    return (this.rest[this.at(foot)]!.z + this.rest[this.at(pair)]!.z) / 2;
  }

  /** Moves a leg on; returns how high its foot is carried. */
  private step(leg: Leg, t: number, ground: Ground): number {
    const { gait, rest } = this;
    const foot = this.at(leg.joints[2]);
    const ankle = rest[foot]!;
    const middle = this.middle(leg) + (leg.ahead ?? 0);
    const reach = gait.length * gait.duty;
    const own = (t - leg.lands + 1) % 1;
    const x = ankle.x + Math.sign(ankle.x) * (leg.wide ?? 0);
    let along: number;
    let lift: number;
    let trail: number;
    if (own < gait.duty) {
      const k = own / gait.duty;
      along = reach * (0.5 - k);
      trail = leg.trail * 0.6 * smooth(Math.max(0, (k - 0.7) / 0.3)); // the heel comes up first
      lift = 0.35 * leg.lift * smooth(Math.max(0, (k - 0.7) / 0.3));
    } else {
      let k = (own - gait.duty) / (1 - gait.duty);
      if (leg.hitch) k += leg.hitch * 0.13 * Math.sin(TAU * k) * (k < 0.5 ? 0.6 : 1);
      along = reach * (smooth(k) - 0.5);
      lift = leg.lift * (0.35 * (1 - smooth(k)) + Math.sin(Math.PI * k));
      trail = leg.trail * (0.6 * (1 - smooth(k)) + 0.75 * Math.sin(Math.PI * k) * (1 - k));
    }
    lift += (leg.toes ?? 0) * Math.sin(trail);
    const z = middle + along;
    const pitch = this.pitch(ground, x, z);
    this.reach(leg, target.set(x, ankle.y + lift + this.footing(ground, x, z), z), trail - pitch);
    return lift;
  }

  /** How high a foot stands: on the highest thing under any part of it, or that would come through. */
  private footing(ground: Ground, x: number, z: number): number {
    const long = this.gait.length * 0.07;
    const slope = Math.tan(this.pitch(ground, x, z));
    let y = ground(x, z);
    for (const a of [-0.6, 0, 0.6])
      for (const b of [-1, 0, 1])
        y = Math.max(y, ground(x + a * long, z + b * long) - slope * b * long);
    return y;
  }

  /** How steeply the ground rises under a foot (radians): the foot lies along it. */
  private pitch(ground: Ground, x: number, z: number): number {
    const long = this.gait.length * 0.07;
    return Math.atan2(ground(x, z + long) - ground(x, z - long), 2 * long);
  }

  /** Puts a leg's last joint at `target`, its foot at its own angle to the ground plus `trail`. */
  private reach(leg: Leg, target: Vector3, trail: number): void {
    const { joints, rest } = this;
    const [hip, knee, foot] = leg.joints.map((n) => this.at(n)) as [number, number, number];
    const ankle = rest[foot]!;
    from.setFromMatrixPosition(joints[hip]!.matrixWorld);
    solveTwoBone(
      from,
      rest[hip]!.distanceTo(rest[knee]!),
      rest[knee]!.distanceTo(ankle),
      target,
      pole.set(0, 0, leg.bends),
      bend,
      end,
    );
    aimBone(joints[hip]!, from, now.setFromMatrixPosition(joints[knee]!.matrixWorld), bend);
    bend.setFromMatrixPosition(joints[knee]!.matrixWorld);
    aimBone(joints[knee]!, bend, now.setFromMatrixPosition(joints[foot]!.matrixWorld), end);
    joints[knee]!.getWorldQuaternion(joints[foot]!.quaternion).invert();
    joints[foot]!.quaternion.multiply(roll.setFromAxisAngle(X, trail));
    joints[foot]!.updateMatrixWorld(true);
  }

  private skin(): void {
    const { from: rest, to } = this;
    const index = rest.getAttribute('skinIndex');
    const weight = rest.getAttribute('skinWeight');
    for (const name of ['position', 'normal'] as const) {
      const source = rest.getAttribute(name);
      const out = to.getAttribute(name) as BufferAttribute;
      for (let i = 0; i < source.count; i++) {
        at.fromBufferAttribute(source, i);
        sum.set(0, 0, 0);
        for (let k = 0; k < 4; k++) {
          const w = weight.getComponent(i, k);
          if (!w) continue;
          now.copy(at);
          const m = this.matrices[index.getComponent(i, k)]!;
          if (name === 'position') now.applyMatrix4(m);
          else now.transformDirection(m);
          sum.addScaledVector(now, w);
        }
        if (name === 'normal') sum.normalize();
        out.setXYZ(i, sum.x, sum.y, sum.z);
      }
      out.needsUpdate = true;
    }
  }

  /** Each foot: where it is over the ground now, and how high it is carried. */
  feet(): Vector3[] {
    return this.gait.legs.map(({ joints: [, , foot] }, i) =>
      new Vector3()
        .setFromMatrixPosition(this.joints[this.at(foot)]!.matrixWorld)
        .setY(this.lifts[i] ?? 0),
    );
  }

  /** Where its eye glows now. */
  eye(i: number): Vector3 {
    const eyes = this.from.userData.eyes as number[][];
    return at.fromArray(eyes[i]!).applyMatrix4(this.matrices[this.at('head')]!);
  }
}
interface Spot {
  y: number;
  z: number;
}
const NONE = [0, 0, 0] as const;
/** From a figure's own space to the world's, and back. */
function world({ x, z, yaw, size }: Place, a: number, b: number): { x: number; z: number } {
  const [s, c] = [Math.sin(yaw) * size, Math.cos(yaw) * size];
  return { x: x + a * c + b * s, z: z - a * s + b * c };
}
function local({ x, z, yaw, size }: Place, a: number, b: number): { x: number; z: number } {
  const [s, c] = [Math.sin(yaw) / size, Math.cos(yaw) / size];
  return { x: (a - x) * c - (b - z) * s, z: (a - x) * s + (b - z) * c };
}
const X = new Vector3(1, 0, 0);
const target = new Vector3();
const from = new Vector3();
const pole = new Vector3();
const bend = new Vector3();
const end = new Vector3();
const now = new Vector3();
const at = new Vector3();
const sum = new Vector3();
const roll = new Quaternion();
