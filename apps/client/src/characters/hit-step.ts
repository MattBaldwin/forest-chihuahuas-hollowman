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
/** After a heavy blow the body goes on moving: the feet keep catching up with it. */
const HEAVY: readonly [readonly Step[], readonly Step[]] = [
  [
    [0.02, 0.13, 0.4],
    [0.26, 0.38, 0.34],
    [0.72, 0.88, 0],
  ],
  [
    [0.13, 0.26, 0.38],
    [0.39, 0.53, 0.12],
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
const CATCHES_AT = 0.12;
const LIFT = 0.06;
/** Hips: how far they sink (m) and turn with the blow (rad), light and heavy. */
const DIP = [0.05, 0.22] as const;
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
const SINK_MOST = 0.24;
/** ... and get there and back no faster than this (m/s): struck in a lunge, it dropped by a third. */
const SINKS = 1.2;
/** How fast it lets go when the body has something else to do (1/s). */
const LET_GO = 14;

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

export class HitStep {
  private readonly rig: LegRig;
  private readonly root: Object3D | null;
  /** How tall it is to a person: one knee-high goes a shorter way, and never more than its own legs are long. */
  size = 1;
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
  /** It walked or ran as the blow landed. */
  private ran = false;
  /** [0]: how fast it goes (m/s). [1]: how far the feet are held by the blow (0..1). */
  private readonly own = new Float64Array(2);

  /** `root`: where the body stands, whatever its own blow does with its hips. */
  constructor(rig: LegRig, root: Object3D | null = null) {
    this.rig = rig;
    this.root = root;
  }

  get active(): boolean {
    return this.t < (this.heavy ? HEAVY_SECONDS : LIGHT_SECONDS) && this.weight > 0.01;
  }

  /** A blow along (x, z) of `strength` 0..1 lands on the pose now shown; `twist` as in the jolt. */
  hit(x: number, z: number, strength: number, twist: number): void {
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
    this.t = FIRST;
    this.weight = 1;
    this.ran = this.own[0]! > WALKS;
    this.own[1] = this.ran ? 0 : 1;
    this.rig.hips.updateWorldMatrix(true, true);
    for (let i = 0; i < 2; i++) this.rig.legs[i]![2].getWorldPosition(this.stood[i]!);
    const [l, r] = this.stood;
    this.step[0] = 0;
    this.step[1] = 0;
    this.over[0] = false;
    this.over[1] = false;
    // (Still reeling from the last one it has that foot out already: the other goes past it.)
    const ahead = l!.dot(this.push) >= r!.dot(this.push);
    this.first = ahead !== reels ? 0 : 1;
    this.comesUp = flat(l!, r!) > WIDE;
    if (this.comesUp) {
      this.rig.hips.getWorldPosition(want).addScaledVector(this.push, SENT);
      this.first = flat(l!, want) >= flat(r!, want) ? 0 : 1;
    }
  }

  /** The blow just landed was a heavy one: it staggers. */
  stagger(): void {
    if (this.t >= LIGHT[0][0]![0] + FIRST) return;
    this.heavy = 1;
    // It stops them where they are.
    this.own[1] = 1;
  }

  /** The foot that gave way to the last blow. */
  get gaveWay(): 0 | 1 {
    return this.first;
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

  /** Where foot `i` comes down from this step (world), into `out`. */
  private lands(i: number, step: Step, out: Vector3): Vector3 {
    const { push, size } = this;
    out.copy(this.rig.goal(i)).addScaledVector(push, step[2] * size);
    if (!this.heavy) return out;
    if (i === this.first && this.step[i] === 0) {
      const short = CATCHES_AT * size - (out.x - hips.x) * push.x - (out.z - hips.z) * push.z;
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
  update(dt: number, free: boolean, reeling = false): void {
    if (!this.active) return;
    this.t += dt;
    if (!free) this.weight = Math.max(0, this.weight - LET_GO * dt);
    if (!this.active) return;
    const { t, rig, push, weight, heavy, own } = this;

    const end = heavy ? HEAVY_SECONDS : LIGHT_SECONDS;
    rig.hips.updateWorldMatrix(true, true);
    // Out fast, back slowly, at rest at both ends.
    const give = ease(t / 0.12) * (1 - ease((t - 0.12) / (end - 0.12))) * this.strength * weight;
    for (let i = 0; i < 2; i++) rig.legs[i]![2].getWorldPosition(rig.goal(i));

    // Where the blow will have the hips. (Out of a lunge of their own they come back as well.)
    rig.hips.getWorldPosition(hips);
    if (this.root) {
      this.root.getWorldPosition(want).sub(hips);
      hips.addScaledVector(push, Math.max(0, want.x * push.x + want.z * push.z));
    }
    hips.addScaledVector(push, SHIFT[heavy]! * this.strength * this.size);

    want.copy(push).multiplyScalar(give * SHIFT[heavy]! * this.size);
    want.y -= give * (this.trips ? TRIPS : DIP[heavy]!) * this.upright * this.size;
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
      const order = i === this.first ? 0 : 1;
      const from = this.stood[i]!;
      const to = rig.goal(i);
      const steps = (heavy ? HEAVY : LIGHT)[order]!;
      let step = steps[this.step[i]!];
      if (heavy && order === 0 && this.comesUp && this.step[i] === 0) step = COMES_UP;
      if (step && t >= step[1]) {
        // Down: it stays here until its next step.
        from.copy(this.over[i] ? this.land[i]! : this.lands(i, step, want));
        this.over[i] = false;
        step = steps[++this.step[i]!];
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
        const hold = near * (1 - ease(out / TRAVEL));
        want.x += (from.x - want.x) * hold;
        want.z += (from.z - want.z) * hold;
        want.y += LIFT * this.size * Math.sin(Math.PI * out);
      } else want.copy(to);
      to.lerp(want, weight * own[1]!);
      sink = Math.max(sink, rig.beyond(rig.legs[i]!, to));
    }
    // Feet this far apart need the hips lower, or a leg would hang short of the ground.
    const faster = SINKS * dt;
    this.sunk = Math.max(0, this.sunk - faster, Math.min(SINK_MOST, sink, this.sunk + faster));
    if (this.sunk > 0) rig.moveHips(want.set(0, -this.sunk, 0), 0);
    for (let i = 0; i < 2; i++) rig.reach(rig.legs[i]!, rig.goal(i));
  }
}
