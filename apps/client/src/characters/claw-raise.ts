/**
 * Claws are seen coming (#372). The swing its claws strike with was recorded with a stick: to draw
 * that back, the body folds over until the back lies flat, the head hangs and the hand is by the
 * knee. At a stick's speed nobody sees it; a creature takes half a second, and seemed to bow. With
 * bare claws it keeps its back and its head up, and the hand goes back beside the head.
 *
 * The blow over, the arm folds in and comes home by its own hip: at full length across the front of
 * it, at the height of a head, it read as another blow that did nothing.
 *
 * On the skeleton, over the swing and under what brings the hand onto the skin (`claw-reach.ts`).
 * Allocates nothing per frame.
 */
import { type Object3D, Vector3 } from 'three';
import { type Arm, bringWrist } from './arm-stop';
import { aimBone } from './ik';

/** Over these phases of the swing it goes up, and the blow comes out of it. */
const GOES_UP = [0.02, 0.4] as const;
const STRIKES = [0.6, 1] as const;
/** ... and the hand quicker and quicker, up to the skin: slower at the end it seemed to be there already. */
const REACHES = [0.78, 1] as const;
/** How much of its lean the back loses, and the neck (0..1). */
const BACK_UP = 0.6;
const HEAD_UP = 0.75;
/** The wrist from its shoulder, at a person's size (m): up, out to its own side, and back. */
const HAND = [0.26, 0.26, 0.06] as const;
/**
 * ... over an elbow that hangs under the line from the shoulder to it, a little out to the side (m). It was
 * left behind the back, where the recorded swing has it, with the hand over the shoulder: no arm folds like that.
 */
const ELBOW = [0.3, -0.6, 0.8] as const;
/** Half way up it is this much further out (m). */
const WIDE = 0.25;
/** Over these phases it folds in, to there (down, out to its own side, ahead); and is let go again. */
const FOLDS = [2, 2.75] as const;
const HOME = [0.42, 0.1, 0.2] as const;
const UNFOLDS = [3.2, 3.9] as const;
/** The nearer the hand is to that height already (m), the less it is moved. */
const BELOW = 0.35;
/** Not for one so much smaller than a person: it claws at a leg, from low down (share of a person's size). */
const TALL = [0.5, 0.8] as const;
/** From shoulder to elbow (m): a person's. */
const UPPER = 0.31;
/** A blow broken off as it winds up lets go of all this over so long (s), not in one frame. */
const LETS_GO = 0.3;

const from = new Vector3();
const at = new Vector3();
const to = new Vector3();
const out = new Vector3();

const smooth = (a: number, b: number, v: number): number => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

const quicker = (a: number, b: number, v: number): number =>
  Math.min(1, Math.max(0, (v - a) / (b - a))) ** 2;

export class ClawRaise {
  private readonly arm: Arm;
  private readonly other: Object3D | null;
  private readonly back: Object3D | null;
  private readonly neck: Object3D | null;
  private readonly head: Object3D | null;
  /** How much of it there is: [0] of the back, [1] of the arm, [3] of its way home; [2]: since it was broken off (s). */
  private readonly had = new Float64Array(4);

  /** `root`: the whole body; `arm`: the one it strikes with; `other`: its other shoulder. */
  constructor(root: Object3D, arm: Arm, other: Object3D | null) {
    this.arm = arm;
    this.other = other;
    this.back = root.getObjectByName('Abdomen') ?? null;
    this.neck = root.getObjectByName('Neck') ?? null;
    this.head = root.getObjectByName('Head') ?? null;
  }

  /** Up there, it stays until it strikes, whatever the swing has it do. */
  private stays = 0;

  get active(): boolean {
    return this.had[0]! > 0 || this.had[1]! > 0 || this.had[3]! > 0;
  }

  /** Nothing of it goes on: what holds the body next has it. */
  drop(): void {
    this.had.fill(0);
  }

  /**
   * `phase`: how far its swing is drawn, or null once there is none; `raised`: that has the arm go
   * up already.
   */
  update(dt: number, phase: number | null, raised: boolean): void {
    const { had } = this;
    if (!this.back || !this.neck || !this.head || !this.other) return;
    const [upper, elbow, hand] = this.arm;
    const size = elbow.getWorldPosition(at).distanceTo(upper.getWorldPosition(from)) / UPPER;
    let trunk: number;
    let lifts: number;
    let home: number;
    if (phase === null) {
      had[2] = had[2]! + dt;
      const left = 1 - smooth(0, LETS_GO, had[2]!);
      trunk = had[0]! * left;
      lifts = had[1]! * left;
      home = had[3]! * left;
      if (left === 0) had[0] = had[1] = had[3] = 0;
    } else {
      const tall = smooth(TALL[0], TALL[1], size);
      const w = smooth(GOES_UP[0], GOES_UP[1], phase) * tall;
      had[0] = trunk = w * (1 - smooth(STRIKES[0], STRIKES[1], phase));
      had[1] = lifts = raised ? 0 : w * (1 - quicker(REACHES[0], REACHES[1], phase));
      had[3] = home =
        smooth(FOLDS[0], FOLDS[1], phase) * (1 - smooth(UNFOLDS[0], UNFOLDS[1], phase)) * tall;
      had[2] = 0;
      this.stays = smooth(0.4, 0.6, phase);
    }
    if (home > 1e-3) this.fold(home, size);
    if (trunk < 1e-3 && lifts < 1e-3) return;
    this.lift(this.back, this.neck, BACK_UP * trunk);
    this.lift(this.neck, this.head, HEAD_UP * trunk);
    if (lifts < 1e-3) return;
    // Out to its side: from the other shoulder to this one, level. Back: a quarter turn on.
    upper.getWorldPosition(from);
    out.copy(from).sub(this.other.getWorldPosition(at)).setY(0).normalize();
    to.copy(from).addScaledVector(out, HAND[1] * size);
    to.y += HAND[0] * size;
    to.x -= out.z * HAND[2] * size;
    to.z += out.x * HAND[2] * size;
    hand.getWorldPosition(at);
    const share = lifts * Math.max(smooth(0, BELOW * size, to.y - at.y), this.stays);
    if (share <= 1e-3) return;
    // (Round, not past the shoulder: so near to it the arm was folded up, and its elbow turned over.)
    at.lerp(to, share).addScaledVector(
      out,
      4 * share * (1 - share) * (1 - this.stays) * WIDE * size,
    );
    const { x, z } = out;
    out.set(x * ELBOW[0] - z * ELBOW[2], ELBOW[1], z * ELBOW[0] + x * ELBOW[2]);
    out.multiplyScalar(share);
    bringWrist(this.arm, at, out);
  }

  /** The wrist `share` of the way to where it hangs, bent, by its own hip. */
  private fold(share: number, size: number): void {
    const [upper, , hand] = this.arm;
    upper.getWorldPosition(from);
    out.copy(from).sub(this.other!.getWorldPosition(at)).setY(0).normalize();
    to.copy(from).addScaledVector(out, HOME[1] * size);
    to.y -= HOME[0] * size;
    to.x += out.z * HOME[2] * size;
    to.z -= out.x * HOME[2] * size;
    bringWrist(this.arm, hand.getWorldPosition(at).lerp(to, share));
  }

  /** Turn `bone` so that `tip` goes `share` of the way to right above it. */
  private lift(bone: Object3D, tip: Object3D, share: number): void {
    bone.getWorldPosition(from);
    tip.getWorldPosition(at);
    const long = at.distanceTo(from);
    to.copy(at).sub(from).divideScalar(long);
    to.multiplyScalar(1 - share);
    to.y += share;
    aimBone(bone, from, at, to.add(from));
  }
}
