/**
 * A weapon that lands gets there (#310, #372). A swing is drawn towards where its target stands; one
 * who reels, bends or walks on is a hand or two beside that, and the second and third whom the sim's
 * sweep hits are not aimed at at all. The stick passed them by, and they bled at nothing. Here wrist,
 * arm and back bring it the last of the way, to whoever a blow is due on.
 *
 * On the skeleton, over all that poses it and before `StickStop`. Allocates nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import { type Arm, bringWrist, type Trunk } from './arm-stop';
import { aimBone, setWorldRotation } from './ik';
import type { WeaponAt } from './stick-stop';

/** From a person's bones to their skin (m), about. */
const FLESH = 0.13;
/** Places along the stick that are looked at, from this share of it on. */
const ALONG = 8;
const FROM = 0.25;
/** Whoever is aimed at, it comes to over these phases of the swing; and lets go at. */
const COMES = [0.35, 0.98] as const;
const GOES = 1.12;
/** Whoever is on its way: from this near, all of it from this near (m). */
const PASSING = [0.75, 0.3] as const;
/** The most it is brought (m); by the wrist (rad), for places at least so far from it (m); by the back (m). */
const MOST = 0.45;
const WRIST = 0.45;
const FROM_HAND = 0.2;
/** The wrist turns no faster than this (rad/s): near the fist a hand's breadth is most of a metre at the end. */
const WRIST_RATE = 6;
const LEANS = 0.24;
/** ... which goes and comes back no faster than this (m/s). */
const LEAN_RATE = 1.4;
/** The shoulder brings the hand less than its own way nearer. */
const GAIN = 1.3;
/** How fast it comes and lets go (1/s). */
const RATE = 18;
const LETS_GO = 6;
/** It is brought no further than this more with every second (m). */
const FASTEST = 2;
const LOOKS = 2;
/** The most the wrist makes up for an arm that was held back (rad). */
const STRAIGHTENS = 0.9;

const from = new Vector3();
const end = new Vector3();
const low = new Vector3();
const high = new Vector3();
const p = new Vector3();
const q = new Vector3();
const at = new Vector3();
const to = new Vector3();
const along = new Vector3();
const axis = new Vector3();
const turn = new Quaternion();
const now = new Quaternion();

const smooth = (a: number, b: number, v: number): number => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** The place on the line `a` to `b` nearest to `v`, to `out`. */
function onLine(v: Vector3, a: Vector3, b: Vector3, out: Vector3): void {
  out.copy(b).sub(a);
  const u = p.subVectors(v, a).dot(out) / (out.lengthSq() || 1);
  out.multiplyScalar(Math.min(1, Math.max(0, u))).add(a);
}

/**
 * How far a stick from `a` to `b` is from somebody's bones (m), hips to head; the nearest place on it
 * goes to `on`, and theirs to `body`.
 */
export function stickToBones(
  trunk: Trunk,
  a: Vector3,
  b: Vector3,
  on: Vector3,
  body: Vector3,
): number {
  trunk.hips.getWorldPosition(low);
  trunk.head.getWorldPosition(high);
  let least = Infinity;
  for (let i = 0; i <= ALONG; i++) {
    q.copy(b)
      .sub(a)
      .multiplyScalar(FROM + ((1 - FROM) * i) / ALONG)
      .add(a);
    onLine(q, low, high, axis);
    const d = axis.distanceTo(q);
    if (d >= least) continue;
    least = d;
    on.copy(q);
    body.copy(axis);
  }
  return least;
}

export class StickReach {
  private readonly arm: Arm;
  private readonly weapon: WeaponAt;
  /** The lowest bone of its back over the hips. */
  private readonly back: Object3D | null;
  /** [0]: how much of it is on (0..1); [1]: how far it was brought last (m); [2]: the back's share (m); [3]: the wrist's (rad). */
  private readonly state = new Float64Array(4);
  private target: Trunk | null = null;
  private readonly tip = new Vector3();
  /** The back may give this much on this frame (m). */
  private most = 0;

  constructor(arm: Arm, weapon: WeaponAt) {
    this.arm = arm;
    this.weapon = weapon;
    let back: Object3D | null = arm[0];
    while (back?.parent && !back.parent.name.startsWith('Hips')) back = back.parent;
    this.back = back?.parent ? back : null;
  }

  get active(): boolean {
    return this.state[0]! > 0;
  }

  /** How much of it is on (0..1). */
  get share(): number {
    return this.state[0]!;
  }

  /** `aimed`: whom the blow is at, `phase`: how far it is; `due`: whom else it still has to hurt. */
  update(dt: number, aimed: Trunk | null, phase: number, due: Trunk | null): void {
    const { state } = this;
    let want = 0;
    if (aimed && phase > COMES[0] && phase < GOES) {
      this.target = aimed;
      want = smooth(COMES[0], COMES[1], phase);
    } else if (due && this.weapon(0, from) && this.weapon(1, end)) {
      const near = 1 - smooth(PASSING[1], PASSING[0], stickToBones(due, from, end, at, to));
      if (near > 0) {
        this.target = due;
        want = near;
      }
    }
    const lets = want < state[0]!;
    state[0] = lets
      ? Math.max(want, state[0]! - LETS_GO * dt)
      : Math.min(want, state[0]! + RATE * dt);
    if (state[0] <= 0 || !this.target) {
      state[1] = 0;
      state[3] = 0;
      return;
    }
    // (Letting go, it follows nobody: it is brought no further than it was.)
    let left = lets
      ? Math.min(MOST, state[1]!) * state[0]
      : Math.min(MOST, state[1]! + FASTEST * dt);
    const leant = state[2]!;
    state[2] = 0;
    this.most = Math.min(LEANS, leant + LEAN_RATE * dt);
    const most = Math.min(WRIST, state[3]! + WRIST_RATE * dt);
    let wrist = most;
    let brought = 0;
    for (let i = 0; i < LOOKS && left > 1e-3; i++) {
      if (!this.weapon(0, from) || !this.weapon(1, end)) return;
      const short = stickToBones(this.target, from, end, at, to) - FLESH;
      if (short <= 1e-3) break;
      const by = Math.min(left, i === 0 && !lets ? short * state[0] : short);
      if (i === 0) left = by;
      to.sub(at).normalize();
      along.copy(end).sub(from).normalize();
      // Across the stick, the wrist; the rest the arm, and what that is short of the back.
      const far = at.distanceTo(from);
      axis.copy(to).addScaledVector(along, -to.dot(along));
      const across = axis.length();
      let done = 0;
      if (far > FROM_HAND && across > 0.2 && wrist > 1e-3) {
        const turns = Math.min(wrist, (by * across) / far, (by * 0.6) / far);
        wrist -= turns;
        axis.divideScalar(across);
        const hand = this.arm[2];
        turn.setFromAxisAngle(along.cross(axis).normalize(), turns);
        setWorldRotation(hand, hand.getWorldQuaternion(now).premultiply(turn));
        hand.updateMatrixWorld(true);
        done = turns * far;
      }
      this.carry(to, by - done);
      left -= by;
      brought += by;
    }
    state[3] = most - wrist;
    if (!lets || brought > state[1]!) state[1] = brought;
  }

  /** Where the stick's end is now, for `straighten`. */
  mark(): void {
    this.weapon(1, this.tip);
  }

  /**
   * The arm was held back since `mark`, and the stick with it: the wrist brings its end back to where
   * it was going, `share` of the way. Left as it was it trailed half a blow behind the fist.
   */
  straighten(share: number): void {
    if (share <= 0 || !this.weapon(0, from) || !this.weapon(1, end)) return;
    along.copy(end).sub(from).normalize();
    to.copy(this.tip).sub(from).normalize();
    const by = along.angleTo(to) * share;
    if (by < 1e-3) return;
    const hand = this.arm[2];
    turn.setFromAxisAngle(along.cross(to).normalize(), Math.min(STRAIGHTENS, by));
    setWorldRotation(hand, hand.getWorldQuaternion(now).premultiply(turn));
    hand.updateMatrixWorld(true);
  }

  /**
   * Bring the hand `by` (m) along `way`, the stick as it is held: turned along with the forearm, its
   * end went three times as far as the hand.
   */
  private carry(way: Vector3, by: number): void {
    if (by < 1e-3) return;
    const [shoulder, , hand] = this.arm;
    hand.getWorldPosition(q);
    end.copy(q).addScaledVector(way, by);
    hand.getWorldQuaternion(now);
    bringWrist(this.arm, low.copy(end));
    this.holds(hand);
    const short = hand.getWorldPosition(q).distanceTo(end);
    const leans = Math.min(this.most - this.state[2]!, short * GAIN);
    if (leans < 5e-3 || !this.back) return;
    this.state[2]! += leans;
    shoulder.getWorldPosition(from);
    this.back.getWorldPosition(p);
    aimBone(this.back, p, from, q.copy(from).addScaledVector(way, leans));
    bringWrist(this.arm, low.copy(end));
    this.holds(hand);
  }

  /** The hand is held as it was (`now`). */
  private holds(hand: Object3D): void {
    setWorldRotation(hand, now);
    hand.updateMatrixWorld(true);
  }
}
