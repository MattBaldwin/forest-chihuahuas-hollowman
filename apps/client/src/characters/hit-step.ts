/**
 * What a struck body's legs do (#310). The sim pushes the body back; without this its feet would
 * slide along with it, and it would tip like a plank. Here the feet stay where they stood, then
 * step to where the body now is, one after the other, the one it falls towards first. The hips
 * turn with the blow and sink, so the knees give. A heavy blow makes it stagger: wider steps,
 * lower hips, and two more steps to stand again. One who walks on through the blow keeps their
 * stride, and only the hips give: feet left standing would drag them down into a split.
 *
 * It plays over whatever poses the body, on its skeleton alone, and allocates nothing.
 */
import { type Object3D, Vector3 } from 'three';
import type { GroundAt } from './ground-contact';
import type { LegRig } from './leg-rig';

/** One step: when the foot is in the air (s), and how far past the body it comes down (m). */
type Step = readonly [from: number, to: number, past: number];
/** The steps of the foot that goes first and of the other: back, and home again. */
const LIGHT: readonly [readonly Step[], readonly Step[]] = [
  [
    [0.03, 0.15, 0.28],
    [0.4, 0.54, 0],
  ],
  [[0.22, 0.36, 0]],
];
/** Struck again before it stands: it goes back half a step, and the other foot comes after. */
const AGAIN: readonly [readonly Step[], readonly Step[]] = [
  [
    [0.02, 0.14, 0.38],
    [0.5, 0.66, 0],
  ],
  [
    [0.18, 0.31, 0.2],
    [0.7, 0.84, 0],
  ],
];
const AGAIN_SECONDS = 0.92;
const AGAIN_SHIFT = 0.31;
/** After a heavy blow the body goes on moving: the feet keep catching up with it. */
const HEAVY: readonly [readonly Step[], readonly Step[]] = [
  [
    [0.02, 0.13, 0.4],
    [0.26, 0.38, 0.02],
    [0.72, 0.88, 0],
  ],
  [
    [0.12, 0.23, 0.08],
    [0.39, 0.53, 0.04],
    [0.9, 1.04, 0],
  ],
];
/**
 * Feet this far apart already (m) do not catch the body by one of them going further yet: the one that
 * is left behind, as the blow sends the body on by so much (m), comes up first. Struck as a dodge set
 * off, it ended in a split of 1.3 m with the hips at the knees (#393).
 */
const WIDE = 0.5;
const SENT = 0.3;
/** No foot comes down further than this from the other (m). */
const LUNGE = 0.8;
/** Staggering, it has further to go, and takes this step instead of its first. */
const COMES_UP: Step = [0.02, 0.16, 0.4];
/**
 * The first step of a stagger comes down at least so far behind the hips (m), or it catches nothing: they
 * sank between two feet that both stood before them, and sat there in the air.
 */
const CATCHES_AT = 0.28;
/** ... and as much further as the blow still sends it on in so long (s), up to this in all (m). */
const LEADS = 0.16;
const LEADS_MOST = 0.45;
const LIFT = 0.06;
/** An ankle this much higher than the other (m) is of a foot in the air. */
const ALOFT = 0.05;
/** The foot in the air goes no faster than this, light and heavy (m/s). */
const STEPS_AT = [5.2, 8.7] as const;
/** Hips: how far they sink (m) and turn with the blow (rad), light and heavy. */
const DIP = [0.06, 0.08] as const;
/** ... and out of a dodge, its feet still far apart. */
const DIP_WIDE = 0.12;
const SHIFT_WIDE = 0.28;
/**
 * The knees bend until a leg is this share of its length, and give all of it with so much room (m).
 * One struck in the depth of a lunge sank by all of it again, down to 0.3 m (#393).
 */
const KNEES = [0.6, 0.7] as const;
const GIVES = 0.2;
/** ... and how far they go with it (m). */
const SHIFT = [0.27, 0.34] as const;
const TURN = [0.55, 0.3] as const;
/**
 * One struck on the run loses a step (s): the stride catches, the knees give (m), and the next steps
 * hurry to make it up. How fast the stride goes in each part, and until when.
 */
const CATCHES = [0.4, 0.11] as const;
const HURRIES = [1.5, 0.33] as const;
const TRIPS = 0.13;
const LIGHT_SECONDS = 0.62;
const HEAVY_SECONDS = 1.1;
/** Already moving on the frame the blow lands (s). */
const FIRST = 0.02;
/** This far from where it stood (m), a foot begins to be let go, and is: the body was moved, not pushed. */
const FARTHEST = [1.1, 1.5] as const;
/** Going faster than this of itself (m/s), it is walking. */
const WALKS = 1.2;
/** A heavy one has carried it as far as it will by now (s). */
const PUSHED_OFF = 0.35;
/** A light blow pushes it no further than this (m): from there on, going that fast is its own doing. */
const PUSHED = 0.4;
/**
 * The hips sink no further than this for feet left behind (m): from there the foot comes along. (A
 * Hollowed that ran on with its feet still held went down to the ground and up again in a frame.)
 */
const SINK_MOST = 0.06;
/** ... and get there and back no faster than this (m/s): struck in a lunge, it dropped by a third. */
const SINKS = 1.2;
/** How fast it lets go when the body has something else to do (1/s). */
const LET_GO = 14;

/**
 * Struck, nobody stands up (s): the hips stay as low as the blow found them, and come up again only once it
 * has sent them off. One bent low in a blow of their own was let go out of it, and straightened up by 15 cm:
 * the first thing seen of every punch was a body standing up.
 */
const STAYS_LOW = 0.26;
const RISES_BY = 0.42;
/** One who staggers is thrown back, and keeps down by only so much of it: lower, no foot caught them. */
const STAGGERS_UP = 0.5;

/** In a blow of its own for so long after it was struck (s), it has nothing left to catch. */
const FOUGHT_ON = 0.3;

/** Ground that differs by this much (m) from one side of it to the other, so far off (m), is a bank. */
const BANK = 0.02;
const AROUND = 0.3;

/** What the blow before still had the hips do dies away over this long (s). */
const LEFT_OVER = 0.3;

const want = new Vector3();
const hips = new Vector3();
const flat = (a: Vector3, b: Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);

const ease = (u: number): number => {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
};
/** How far through a step (0..1). */
const through = (t: number, w: Step): number =>
  Math.min(1, Math.max(0, (t - w[0]) / (w[1] - w[0])));
/** A foot is over its new place before it comes down on it. */
const TRAVEL = 0.78;
/** ... and off the ground before it goes anywhere. */
const LIFTS_BY = 0.14;

export class HitStep {
  private readonly rig: LegRig;
  private readonly root: Object3D | null;
  private readonly body: Object3D | null;
  private readonly model = new Vector3();
  /** How tall it is to a person: one knee-high goes a shorter way, and never more than its own legs are long. */
  size = 1;
  /** The ground's height: on a slope a foot comes down on it, not level with where it was. */
  groundAt: GroundAt = null;
  /** Where each foot stood when the blow landed (world). */
  private readonly stood = [new Vector3(), new Vector3()] as const;
  /** The way the blow pushes (world, level, length 1). */
  private readonly push = new Vector3();
  private twist = 0;
  /** How far the hips are moved and turned now, and what of it an earlier blow left (world m, rad). */
  private readonly moved = new Vector3();
  private readonly left = new Vector3();
  private readonly turned = new Float64Array(2);
  /** How far the hips are down for the feet (m). */
  private sunk = 0;
  private strength = 0;
  private heavy = 0;
  /** The foot that steps first. */
  private first: 0 | 1 = 0;
  /** It is the one behind (see `WIDE`). */
  private comesUp = false;
  /** The step each foot is on. */
  private readonly step = [0, 0];
  /** Where it is coming down, once it is over the place. */
  private readonly land = [new Vector3(), new Vector3()] as const;
  private readonly over = [false, false];
  private t = Number.POSITIVE_INFINITY;
  private weight = 0;
  /** How much of it the hips still have: in a blow of their own the feet are that one's, and they give all the same. */
  private gives = 0;
  /** How high the hips were over the body's own ground as it landed (m). */
  private low = 0;
  /** How long a blow of its own has had the body since (s). */
  private waited = 0;
  /** Where the body was a frame ago. */
  private readonly was = new Vector3();
  private readonly ground = new Vector3();
  /** It walked or ran as the blow landed. */
  private ran = false;
  /** [0]: how fast it goes (m/s). [1]: how far the feet are held by the blow (0..1). [2]: how fast
   * the blow still sends it along (m/s). */
  private readonly own = new Float64Array(3);

  /** `root`: where the body stands, whatever its own blow does with its hips. `body`: its pose, as it is let down onto the ground. */
  constructor(rig: LegRig, root: Object3D | null = null, body: Object3D | null = null) {
    this.body = body;
    this.rig = rig;
    this.root = root;
  }

  private get lasts(): number {
    return this.heavy ? HEAVY_SECONDS : this.again ? AGAIN_SECONDS : LIGHT_SECONDS;
  }
  /** It is the second in a row: half a step back. */
  private again = false;

  get active(): boolean {
    return this.t < this.lasts && Math.max(this.weight, this.gives) > 0.01;
  }

  /** A blow along (x, z) of `strength` 0..1 lands on the pose now shown; `twist` as in the jolt; `again`: half a step back. */
  hit(x: number, z: number, strength: number, twist: number, again = false): void {
    const n = Math.hypot(x, z);
    if (n < 1e-6) return;
    // They go on from where the last blow has them, or they would spring back in one frame.
    const reels = this.active;
    if (reels) {
      this.left.copy(this.moved);
      this.turned[1] = this.turned[0]!;
    } else {
      this.left.set(0, 0, 0);
      this.turned[1] = 0;
      this.sunk = 0;
    }
    this.push.set(x / n, 0, z / n);
    this.twist = twist;
    this.strength = strength;
    this.heavy = 0;
    this.again = again;
    this.t = FIRST;
    this.waited = 0;
    this.own[2] = 0;
    this.root?.getWorldPosition(this.was);
    this.weight = 1;
    this.gives = 1;
    this.ran = this.own[0]! > WALKS;
    this.own[1] = this.ran ? 0 : 1;
    this.rig.hips.updateWorldMatrix(true, true);
    for (let i = 0; i < 2; i++) this.rig.legs[i]![2].getWorldPosition(this.stood[i]!);
    this.rig.hips.getWorldPosition(hips);
    this.low = hips.y - (this.root ? this.root.getWorldPosition(want).y : 0);
    const [l, r] = this.stood;
    this.floor = 0;
    this.steep = 0;
    const { body, groundAt } = this;
    if (body && groundAt) {
      body.getWorldPosition(this.model);
      const over = Math.min(l!.y - groundAt(l!.x, l!.z), r!.y - groundAt(r!.x, r!.z));
      this.floor = over - (Math.min(l!.y, r!.y) - this.model.y);
      const { x, z } = this.model;
      const [ahead, back] = [groundAt(x, z + AROUND), groundAt(x, z - AROUND)];
      const [left, right] = [groundAt(x + AROUND, z), groundAt(x - AROUND, z)];
      const uneven = Math.max(Math.abs(ahead - back), Math.abs(left - right));
      this.steep = Number.isFinite(over + uneven) ? Math.min(1, uneven / BANK) : 0;
    }
    this.step[0] = 0;
    this.step[1] = 0;
    this.over[0] = false;
    this.over[1] = false;
    // (Still reeling from the last one it has that foot out already: the other goes past it.)
    const ahead = l!.dot(this.push) >= r!.dot(this.push);
    this.first = ahead !== reels ? 0 : 1;
    // One caught in the air comes down before it steps: it hung there through the pause and that step as
    // well, or the other went meanwhile and slid (#310).
    const higher = l!.y - r!.y;
    if (higher > ALOFT * this.size) l!.y = r!.y;
    else if (-higher > ALOFT * this.size) r!.y = l!.y;
    this.comesUp = flat(l!, r!) > WIDE;
    if (this.comesUp) {
      this.rig.hips.getWorldPosition(want).addScaledVector(this.push, SENT);
      this.first = flat(l!, want) >= flat(r!, want) ? 0 : 1;
    }
  }

  /**
   * Its own blow has the body: this waits, from where that one has the feet. Left as it was, a hit taken
   * on the way in put them back 0.7 m to where they had stood then, for one picture, as the blow was
   * broken off by the next.
   */
  waits(dt: number): void {
    if (!this.active) return;
    this.waited += dt;
    for (let i = 0; i < 2; i++) this.rig.legs[i]![2].getWorldPosition(this.stood[i]!);
  }

  /**
   * It comes out of a blow and its guard of itself. Going on with that for `FOUGHT_ON` and more it was not
   * knocked out of it: the step to catch itself came seconds later, and for nothing.
   */
  forgets(): void {
    if (this.waited > FOUGHT_ON) this.t = Number.POSITIVE_INFINITY;
  }

  /** The blow just landed was a heavy one: it staggers. */
  stagger(): void {
    if (this.t >= LIGHT[0][0]![0] + FIRST) return;
    this.heavy = 1;
    // It stops them where they are.
    this.own[1] = 1;
  }

  /** The feet are where the blow has them, and not where the pose would. */
  get holds(): boolean {
    return this.active && this.own[1]! > 0.5;
  }

  /** The foot that gave way to the last blow. */
  get gaveWay(): 0 | 1 {
    return this.first;
  }

  /** When after the blow (s) the foot that gave way sets off home, and when it is over the place. */
  get comesHome(): readonly [from: number, to: number] {
    const steps = (this.heavy ? HEAVY : this.again ? AGAIN : LIGHT)[0];
    const [from, to] = steps[steps.length - 1]!;
    return [from + (to - from) * LIFTS_BY, from + (to - from) * TRAVEL];
  }

  /** The foot in the air on one of its steps (-1: neither), and for how long yet (s). */
  get stepsWith(): -1 | 0 | 1 {
    if (!this.active || this.own[1]! < 0.5) return -1;
    if (this.inAir(this.first)) return this.first;
    return this.inAir(1 - this.first) ? ((1 - this.first) as 0 | 1) : -1;
  }
  /** ... no faster than this (m/s): a stagger throws it back, a light blow does not. */
  get stepsAt(): number {
    return STEPS_AT[this.comesUp ? 0 : this.heavy]!;
  }
  get stepsFor(): number {
    const foot = this.stepsWith;
    return foot < 0 ? 0 : Math.max(0, this.stepOf(foot)![1] - this.t);
  }
  private inAir(foot: number): boolean {
    const step = this.stepOf(foot);
    return step !== undefined && this.t >= step[0] && this.t < step[1];
  }
  private stepOf(foot: number): Step | undefined {
    const n = this.step[foot]!;
    const order = foot === this.first ? 0 : 1;
    if (this.heavy && order === 0 && this.comesUp && n === 0) return COMES_UP;
    return (this.heavy ? HEAVY : this.again ? AGAIN : LIGHT)[order]![n];
  }

  /** It was struck on the run, and has yet to find its stride again. */
  private get trips(): boolean {
    return this.active && this.ran && !this.heavy && this.t < HURRIES[1] + LEFT_OVER;
  }

  /** How fast the stride goes now (a share of what the ground asks for). */
  get stride(): number {
    if (!this.trips) return 1;
    const { t } = this;
    if (t < CATCHES[1]) return CATCHES[0];
    return t < HURRIES[1] ? HURRIES[0] : 1;
  }

  /** How fast it goes, every frame (m/s): whether it walked as a blow landed. */
  goes(speed: number): void {
    this.own[0] = speed;
  }

  /** How much of its dip there is room for: 1 standing, 0 with the knees bent as far as they go. */
  private get upright(): number {
    const { rig } = this;
    const l = rig.room(rig.legs[0], rig.goal(0), KNEES[this.heavy]!);
    const r = rig.room(rig.legs[1], rig.goal(1), KNEES[this.heavy]!);
    return Math.min(1, Math.max(0, Math.min(l, r) / GIVES));
  }

  /** How high over the ground the body's own floor was as the blow landed (m). */
  private floor = 0;
  /** ... and how much of a bank it is there: on the level the pose is right as it is (0..1). */
  private steep = 0;
  /**
   * How high (world) foot `i` of the pose is with the ground of `at` under it: a pose is made for level
   * ground, and one that stepped back downhill or uphill hung in the air there, or went into it.
   */
  private onGround(i: number, at: Vector3): number {
    const { y } = this.rig.goal(i);
    if (this.steep === 0 || !this.groundAt) return y;
    const under = this.groundAt(at.x, at.z);
    return Number.isFinite(under) ? y + (under - this.model.y + this.floor) * this.steep : y;
  }

  /** Where foot `i` comes down from this step (world), into `out`. */
  private lands(i: number, step: Step, out: Vector3): Vector3 {
    const { push, size } = this;
    out.copy(this.rig.goal(i)).addScaledVector(push, step[2] * size);
    if (!this.heavy) return out;
    const n = this.step[i]!;
    const leads = n > 0 ? 0 : LEADS * Math.min(4, this.own[2]!);
    if (leads > 0.02 || (i === this.first && n === 0)) {
      const short =
        Math.min(LEADS_MOST, leads + (i === this.first && n === 0 ? CATCHES_AT : 0)) * size -
        (out.x - hips.x) * push.x -
        (out.z - hips.z) * push.z;
      if (short > 0) out.addScaledVector(push, short);
    }
    const other = this.over[1 - i] ? this.land[1 - i]! : this.stood[1 - i]!;
    const wide = flat(out, other);
    if (wide > LUNGE) {
      out.x = other.x + ((out.x - other.x) * LUNGE) / wide;
      out.z = other.z + ((out.z - other.z) * LUNGE) / wide;
    }
    return out;
  }

  /**
   * `free`: it stands, with nothing else for its legs to do. `reeling`: the blow still has hold of
   * it; however fast it goes, it is not walking yet.
   */
  update(dt: number, free: boolean, reeling = false, fights = false): void {
    if (!this.active) return;
    this.t += dt;
    if (!free) this.weight = Math.max(0, this.weight - LET_GO * dt);
    if (!free && !fights) this.gives = this.weight;
    if (!this.active) return;
    const { t, rig, push, weight, heavy, own } = this;

    const further = this.again && !heavy ? AGAIN_SHIFT : SHIFT[heavy]!;
    const shift = heavy && this.comesUp ? SHIFT_WIDE : further;
    const end = this.lasts;
    rig.hips.updateWorldMatrix(true, true);
    // Out fast, back slowly, at rest at both ends.
    const give =
      ease(t / 0.12) * (1 - ease((t - 0.12) / (end - 0.12))) * this.strength * this.gives;
    for (let i = 0; i < 2; i++) rig.legs[i]![2].getWorldPosition(rig.goal(i));
    this.body?.getWorldPosition(this.model);

    // Where the blow will have the hips. (Out of a lunge of their own they come back as well.)
    rig.hips.getWorldPosition(hips);
    if (this.root) {
      this.root.getWorldPosition(want);
      if (dt > 0) {
        const { was } = this;
        const on = (want.x - was.x) * push.x + (want.z - was.z) * push.z;
        own[2] = own[2]! + (Math.max(0, on / dt) - own[2]!) * (1 - Math.exp(-dt / 0.02));
      }
      this.was.copy(want);
      want.sub(hips);
      hips.addScaledVector(push, Math.max(0, want.x * push.x + want.z * push.z));
    }
    hips.addScaledVector(push, shift * this.strength * this.size);

    want.copy(push).multiplyScalar(give * shift * this.size);
    let down =
      give *
      (this.trips ? TRIPS : heavy && this.comesUp ? DIP_WIDE : DIP[heavy]!) *
      this.upright *
      this.size;
    if (this.root) {
      const up = hips.y - this.root.getWorldPosition(this.ground).y - this.low;
      const lies = 1 - ease((t - STAYS_LOW) / (RISES_BY - STAYS_LOW));
      // (One or the other: both together, they sat down on nothing.)
      down = Math.max(down, up * lies * this.gives * (heavy ? STAGGERS_UP : 1));
    }
    want.y -= down;
    const still = (1 - ease((t - FIRST) / LEFT_OVER)) * weight;
    want.addScaledVector(this.left, still);
    this.moved.copy(want);
    this.turned[0] = this.twist * give * TURN[heavy]! + this.turned[1]! * still;
    rig.moveHips(want, this.turned[0]!);

    let gone = 0;
    for (let i = 0; i < 2; i++) gone = Math.max(gone, flat(this.stood[i]!, rig.goal(i)));
    const walks = own[0]! > WALKS && (heavy ? !reeling && t > PUSHED_OFF : gone > PUSHED);
    if (walks) own[1] = Math.max(0, own[1]! - LET_GO * dt);

    let sink = 0;
    for (let i = 0; i < 2; i++) {
      const from = this.stood[i]!;
      const to = rig.goal(i);
      let step = this.stepOf(i);
      if (step && t >= step[1]) {
        // Down: it stays here until its next step.
        from.copy(this.over[i] ? this.land[i]! : this.lands(i, step, want));
        from.y = this.onGround(i, from);
        this.over[i] = false;
        this.step[i]!++;
        step = this.stepOf(i);
      }
      if (step) {
        const out = through(t, step);
        this.lands(i, step, want);
        // Over its place, it comes straight down, whatever the body does meanwhile.
        if (this.over[i]) want.copy(this.land[i]!);
        else if (out >= TRAVEL) {
          this.over[i] = true;
          this.land[i]!.copy(want);
        }
        const gap = flat(from, to);
        const near = 1 - ease((gap - FARTHEST[0]) / (FARTHEST[1] - FARTHEST[0]));
        const hold = near * (1 - ease((out - LIFTS_BY) / (TRAVEL - LIFTS_BY)));
        want.x += (from.x - want.x) * hold;
        want.z += (from.z - want.z) * hold;
        want.y = this.onGround(i, want);
        // (Not from under the ground, where a pose that sinks has it.)
        want.y = Math.max(want.y, Math.min(from.y, want.y + LIFT * this.size));
        want.y += LIFT * this.size * Math.sin(Math.PI * out);
      } else {
        want.copy(to);
        want.y = this.onGround(i, to);
      }
      to.lerp(want, weight * own[1]!);
      sink = Math.max(sink, rig.beyond(rig.legs[i]!, to));
    }
    // Feet this far apart need the hips lower, or a leg would hang short of the ground.
    const faster = SINKS * dt;
    this.sunk = Math.max(0, this.sunk - faster, Math.min(SINK_MOST, sink, this.sunk + faster));
    if (this.sunk > 0) rig.moveHips(want.set(0, -this.sunk, 0), 0);
    for (let i = 0; i < 2; i++) {
      rig.reach(rig.legs[i]!, rig.goal(i));
      const next = this.stepOf(i);
      const lies = next ? 1 - Math.sin(Math.PI * through(t, next)) : 1;
      rig.levels(rig.legs[i]!, lies * weight * own[1]! * (1 - this.steep));
    }
  }
}
