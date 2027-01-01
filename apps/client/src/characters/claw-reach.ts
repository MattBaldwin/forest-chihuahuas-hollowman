/**
 * Claws that land are on the skin they hurt (#310). A swing is drawn for a weapon and for a body that
 * stands still: a bare hand passed a third of a metre from the wound, and further from one who ran.
 * Here the striking arm goes the rest of the way in time for the hit, and lets go with the blow. The
 * hand stops where its first finger touches the skin as it is drawn (`body-skin.ts`), and neither it
 * nor the forearm goes on into the body (#378).
 *
 * On the skeleton, over all that poses it. Allocates nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import { type Arm, bringWrist, type Trunk } from './arm-stop';
import { aimBone } from './ik';
import type { BodySkin } from './body-skin';
import { drawnHand } from './drawn-hand';

/** From the middle of a person's trunk to a palm on its skin (m), and hips to head. */
const SKIN = 0.17;
const PERSON = 0.66;
/** The same for a leg (m): a creature whose hand is below the hips claws at the nearer one. */
const LEG = 0.09;
/** It lands no higher than this share of the way from the hips to the head. */
const HIGHEST = 0.85;
/**
 * The phases of the swing it comes in over (knee-high, or from beside its head: there sooner, the hand
 * lay in front of them for three pictures before it hurt), and the one it lets go at.
 */
const COMES = [0.5, 0.98] as const;
const COMES_DOWN = 0.75;
/** Knee-high, and tall enough to raise it (share of a person's size; as `claw-raise.ts`). */
const TALL = [0.5, 0.8] as const;
const GOES = 1.2;
/** From this phase it knows how far its arm will be short. */
const SEES = 0.15;
/** How fast it comes, at most, and goes (1/s). */
const RATE = 14;
const LETS_GO = 3.5;
/** From here to here it comes near enough to touch; and draws off. */
const COMES_ON = [0.3, 0.6] as const;
const DRAWS_OFF = [1.3, 2.2] as const;
/**
 * It is on the skin as the blow lands, not before: with so long to go (s) it is still as far off as it
 * covers in that time at this speed (m/s, at a person's size), up to so far (m) (#372).
 */
const CLOSES = 9;
const OFF_MOST = 0.32;
/** With it on, the palm goes no faster than in the fastest blow (m/s, at a person's size). */
const FASTEST = 18;
/** ... nor than this pushed out of a body as well: the fastest hand of the recorded blows. */
const PUSHED_FASTEST = 21;
/** ... and once it has torn loose from them, no faster than this. */
const LOOSE_FASTEST = 6;
/** From this phase it is loose: it follows nobody's skin any more. */
const LOOSE = 1.005;
/** ... and is drawn off it, back the way it came, so fast (m/s): the recorded blow goes on through them. */
const DRAWN_OFF = 2;
/** It lands no further round the body from the side of its shoulder than this (cosine). */
const ROUND = 0.75;
/** It changes to the other leg only for one nearer by this (m), and the side it lands on this fast (rad/s). */
const OTHER_LEG = 0.12;
/** A palm comes no nearer to its shoulder than this many upper arms. */
const FOLDS = 1.7;
const TURNS = 5;
/**
 * What a straight arm is short of, the back leans: at most so far at the shoulder (m), and so fast
 * (m/s), at a person's size.
 */
const LEANS = 0.24;
const LEANS_BACK = 0.1;
const LEANS_EARLY = 0.11;
/** (The shoulder brings the hand less than its own way nearer.) */
const GAIN = 1.6;
const LEAN_RATE = 1.6;
const STANDS_RATE = 0.8;
/** With it the head goes no faster than in the fastest blow (m/s, at a person's size); and what of that the shoulder has. */
const HEAD_FASTEST = 9.8;
const HEAD_SHARE = 0.8;
/** …and once the blow has landed it goes back up: the phase it does at. */
const STANDS_UP = 1.02;
/** How hard the elbow swings clear of a body its forearm is in (m, at a person's size). */
const ELBOW_OUT = 1;
/** An arm is never stretched further than this (m). */
const MOST = 0.7;
/** Someone's hips further off than this are not what it strikes (m). */
const NEAR = 2.2;
/** Half a finger's thickness (m, at a person's size), and how far past its last joint it goes. */
const FINGER = 0.008;
const TIP = 0.9;
/** Half a knuckle's thickness (m). */
const KNUCKLE = 0.018;
/** The same of the back of the hand, half-way to the wrist. */
const BACK = 0.036;
/** The points down the forearm that stay out of the body, from the elbow; and half its thickness there. */
const FOREARM = [0.35, 0.5, 0.65, 0.8, 0.95] as const;
const THICK = [0.05, 0.048, 0.042, 0.036, 0.034] as const;
/** The same of the upper arm, from the shoulder; how fast the back gives way (m/s), and comes back. */
const UPPER_ARM = [0.55, 0.8, 1] as const;
const UPPER_THICK = 0.055;
/** The middle of the head from its bone, and half its width (m). */
const HEAD_AT = new Vector3(0, 0.1, 0.02);
const HEAD_THICK = 0.135;
const GIVES_WAY = 1.2;
const COMES_BACK = 0.4;
/** The hand is no further from the skin it is to touch than this (m). */
const OFF = 0.6;
/** The hand turns with the forearm: it is put on the skin in so many looks. */
const LOOKS = 6;
/** From shoulder to elbow (m): a person's. */
const UPPER = 0.31;

const palm = new Vector3();
const low = new Vector3();
const high = new Vector3();
const shoulder = new Vector3();
const by = new Vector3();
const to = new Vector3();
const p = new Vector3();
const q = new Vector3();
const upper = new Quaternion();
const fore = new Quaternion();

const smooth = (a: number, b: number, v: number): number => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

export class ClawReach {
  /** How much of it is on (0..1). */
  private readonly on = new Float64Array(1);
  /** What it last moved the palm by, whole (world): letting go, that fades, and follows no one. */
  private readonly moved = new Vector3();
  /** Where on the body it lands (world), while it is on. */
  readonly at = new Vector3();
  private readonly arm: Arm;
  /** The middle of the palm, in the hand's own frame. */
  private readonly palm: Vector3;

  private readonly root: Object3D;
  private readonly start = new Vector3();
  /** Where the palm was drawn last, in the root's frame. */
  private readonly was = new Vector3();
  /** And the head. */
  private readonly headWas = new Vector3();
  /** How far off the skin the hand still is on purpose (m). */
  private shy = 0;
  /** How strictly it is kept out of the body (0..1): drawing off, its own way is out. */
  private firm = 1;
  /** Which of their legs (-1: none yet), and whether `out` is this blow's already. */
  private leg = -1;
  private aimed = false;
  /** Whom this blow is at. */
  private struck: Trunk | null = null;
  /** The way out of the body it strikes at, level (world, unit). */
  private readonly out = new Vector3();
  /** Each finger's last joint and the one before; and its knuckle. */
  private readonly fingers: readonly (readonly [Object3D, Object3D])[];
  private readonly knuckles: readonly Object3D[];
  /** Instead of those, where its hand is drawn all in one: places on it, in the hand's own frame. */
  private readonly drawn: readonly Vector3[];
  /** The lowest bone of its back over the hips. */
  private readonly back: Object3D | null;
  private readonly head: Object3D | null;
  /** How far its shoulder leans towards whom it strikes (m), and how far it should. */
  private readonly lean = new Float64Array(2);

  /** `root`: the whole body, as the sim places it. */
  constructor(root: Object3D, arm: Arm, palmOfHand: Vector3) {
    this.root = root;
    this.arm = arm;
    this.palm = palmOfHand;
    const fingers: (readonly [Object3D, Object3D])[] = [];
    arm[2].traverse((o) => {
      const last = 'isBone' in o && !o.children.some((c) => 'isBone' in c);
      if (last && o !== arm[2] && o.parent) fingers.push([o, o.parent]);
    });
    this.drawn = drawnHand(root, arm[2]);
    this.fingers = fingers;
    let back: Object3D | null = arm[0];
    while (back?.parent && !back.parent.name.startsWith('Hips')) back = back.parent;
    this.back = back?.parent ? back : null;
    this.head = root.getObjectByName('Head') ?? null;
    this.knuckles = arm[2].children.filter((o) => 'isBone' in o);
  }

  get active(): boolean {
    return this.on[0]! > 0 || this.lean[0]! !== 0;
  }

  /** It strikes at nobody any more: what holds the body next has the arm and the back. */
  drop(): void {
    this.on.fill(0);
    this.lean.fill(0);
    this.struck = null;
    this.landed = false;
    this.off = 0;
  }

  /** `lands`: its blow is about to land, or has; `phase`: how far the swing is; `left`: how long until it lands (s). */
  update(
    dt: number,
    lands: boolean,
    phase: number,
    bodies: readonly { readonly trunk?: Trunk | null }[],
    left = 0,
  ): void {
    const { on } = this;
    this.shy = Math.min(OFF_MOST, CLOSES * left) * Math.max(1, this.size());
    const holds = lands && phase < GOES;
    const from = COMES[0] + (COMES_DOWN - COMES[0]) * smooth(TALL[0], TALL[1], this.size());
    const want = holds ? smooth(from, COMES[1], phase) : 0;
    on[0] = Math.max(on[0]! - LETS_GO * dt, Math.min(on[0]! + RATE * dt, want));
    // (Whoever its blow puts down is nobody's target any more, but is still there.)
    if (phase < LOOSE) this.landed = lands && phase >= 1;
    if (phase < SEES) {
      this.struck = null;
      this.leg = -1;
      this.aimed = false;
    }
    const trunk = this.nearest(bodies) ?? this.struck;
    this.struck = trunk;
    trunk?.skin?.pose();
    this.leanIn(dt, holds && phase < STANDS_UP && trunk !== null);
    if (on[0] >= 1e-3) {
      // (After them yet, the hand was on the other side of a body that turned into its own blow.)
      if (trunk && holds && phase < LOOSE) this.look(trunk, dt);
      if (phase < LOOSE || !this.landed) {
        this.bring(smooth(0, 1, on[0]), dt, FASTEST);
        this.off = 0;
      } else this.drawOff(smooth(0, 1, on[0]), dt);
    } else if (trunk && holds && phase >= SEES) {
      // The back leans in from here: later, it had to come all at once, with the blow's own throw.
      this.look(trunk, dt);
      this.lean[1] = Math.min(this.lean[1]!, LEANS_EARLY * Math.max(1, this.size()));
    } else if (trunk) {
      trunk.hips.getWorldPosition(low);
      by.copy(shoulder).sub(low).setY(0).normalize();
      // (A back that still leans goes round with it: at once, it threw the head to the other side.)
      if (this.lean[0] !== 0) this.turnTo(by, dt);
      this.out.copy(by);
    }
    this.firm =
      smooth(COMES_ON[0], COMES_ON[1], phase) * (1 - smooth(DRAWS_OFF[0], DRAWS_OFF[1], phase));
    if (trunk?.skin && this.firm > 0) {
      this.keepBack(trunk.skin, dt);
      this.stayOut(trunk.skin);
      if (this.keepBack(trunk.skin, dt)) this.stayOut(trunk.skin);
      // (Out of a body that turned into it meanwhile it goes no faster than in its blow, or home: it was on
      // the other side of a leg in one picture.)
      to.copy(this.palm).applyMatrix4(this.arm[2].matrixWorld);
      const fastest = this.landed && phase >= LOOSE ? LOOSE_FASTEST : PUSHED_FASTEST;
      if (on[0]! > 0 && this.goesNoFaster(fastest * dt)) this.bringPalm();
    }
    this.seen();
  }

  /** Towards the body its arm was too short for on the last frame, and back up. */
  private leanIn(dt: number, holds: boolean): void {
    const { lean } = this;
    // (Held back from a body in its way, it comes forward again slowly.)
    if (!holds) lean[1] = Math.min(0, lean[1]! + COMES_BACK * this.size() * dt);
    const size = Math.max(1, this.size());
    const step = (holds ? LEAN_RATE : STANDS_RATE) * size * dt;
    const was = lean[0]!;
    lean[0] = Math.max(was - step, Math.min(was + step, lean[1]!));
    this.tip(was);
    if (lean[0] === was && was <= 0) return;
    // The blow itself throws the head forward: the back leans on only as far as that leaves room.
    const room = this.head && dt > 0 ? HEAD_FASTEST * this.size() * dt - this.headGoes() : Infinity;
    const most = Math.max(0, room) * HEAD_SHARE;
    lean[0] = Math.max(was - most, Math.min(was + most, lean[0]));
    // (Or back, where that alone is too fast: its lean goes round with whom it leans to.)
    if (room < 0 && lean[0] > 0) lean[0] = Math.max(0, lean[0] + room * HEAD_SHARE);
    this.tip(lean[0] - was);
  }

  /** Tip the back so that the shoulder goes `by` (m) towards whom it strikes. */
  private tip(by: number): void {
    if (by === 0 || !this.back) return;
    this.arm[0].getWorldPosition(shoulder);
    this.back.getWorldPosition(p);
    aimBone(this.back, p, shoulder, q.copy(shoulder).addScaledVector(this.out, -by));
  }

  /** How far the head is from where it was drawn last, over its own ground (m). */
  private headGoes(): number {
    this.head!.getWorldPosition(p);
    return p.distanceTo(this.root.localToWorld(q.copy(this.headWas)));
  }

  private seen(): void {
    if (this.head) this.root.worldToLocal(this.head.getWorldPosition(this.headWas));
    this.was.copy(this.palm).applyMatrix4(this.arm[2].matrixWorld);
    this.root.worldToLocal(this.was);
  }

  /** Where on that body the claws land (world), from where the palm is now. */
  private aimAt(trunk: Trunk, dt: number): void {
    trunk.hips.getWorldPosition(low);
    trunk.head.getWorldPosition(high);
    let out = SKIN * Math.min(1.2, low.distanceTo(high) / PERSON);
    const u = (palm.y - low.y) / Math.max(1e-3, high.y - low.y);
    if (u < 0 && trunk.legs) {
      this.onLeg(trunk.legs, palm.y);
      // An arm does not fold up to a place right by its shoulder: that near, it lands lower down.
      const flat = Math.max(0, Math.hypot(to.x - shoulder.x, to.z - shoulder.z) - LEG);
      const fold = FOLDS * UPPER * this.size();
      const down = Math.sqrt(Math.max(0, fold * fold - flat * flat));
      if (shoulder.y - down < palm.y) this.onLeg(trunk.legs, shoulder.y - down);
      out = LEG;
    } else to.copy(low).lerp(high, Math.min(HIGHEST, Math.max(0, u)));
    // On the side it is on already, but no further round than its arm goes.
    by.set(palm.x - to.x, 0, palm.z - to.z).normalize();
    p.set(shoulder.x - to.x, 0, shoulder.z - to.z).normalize();
    if (by.dot(p) < ROUND) {
      const side = Math.sqrt(1 - ROUND * ROUND) * (p.z * by.x - p.x * by.z < 0 ? -1 : 1);
      by.set(p.x * ROUND + p.z * side, 0, p.z * ROUND - p.x * side);
    }
    // A palm by the middle of a leg is on one side, then the other: the blow does not go to and fro.
    if (this.aimed) this.turnTo(by, dt);
    this.aimed = true;
    this.out.copy(by);
    to.addScaledVector(this.out, out);
  }

  /** From the way out it has to this one (level, unit; in place), no faster than it may turn. */
  private turnTo(way: Vector3, dt: number): void {
    const was = Math.atan2(this.out.z, this.out.x);
    const turn = Math.atan2(way.z, way.x) - was;
    const most = TURNS * dt;
    const go = was + Math.max(-most, Math.min(most, Math.atan2(Math.sin(turn), Math.cos(turn))));
    way.set(Math.cos(go), 0, Math.sin(go));
  }

  /** The place on the nearer of `legs` that is nearest to its shoulder's own, `height` up (to `to`). */
  private onLeg(legs: NonNullable<Trunk['legs']>, height: number): void {
    let least = Infinity;
    let nearer = this.leg;
    for (let i = 0; i < legs.length; i++) {
      // (The other one only if it is nearer by more than a leg's width.)
      const kept = this.leg < 0 || i === this.leg ? 0 : OTHER_LEG;
      const leg = legs[i]!;
      for (let k = 0; k < 2; k++) {
        leg[k]!.getWorldPosition(high);
        leg[k + 1]!.getWorldPosition(low);
        by.copy(low).sub(high);
        const along = by.dot(p.copy(shoulder).setY(height).sub(high)) / (by.lengthSq() || 1);
        p.copy(high).addScaledVector(by, Math.min(1, Math.max(0, along)));
        const d = p.distanceTo(shoulder) + kept;
        if (d >= least) continue;
        least = d;
        nearer = i;
        to.copy(p);
      }
    }
    this.leg = nearer;
  }

  /**
   * How far the hand (and `whole`: the forearm) has to go out for its first point to be on the skin
   * (m; less than 0: in). That point goes to `q`. NaN: it does not meet the body.
   */
  private toSkin(skin: BodySkin, whole: boolean, shy = 0): number {
    const [, elbow, hand] = this.arm;
    const size = this.size();
    // (Read from the bones as they are now, all brought up to date at once.)
    elbow.updateWorldMatrix(true, true);
    let most = Number.NaN;
    if (this.drawn.length > 0) {
      for (let i = 0; i < this.drawn.length; i++) {
        p.copy(this.drawn[i]!).applyMatrix4(hand.matrixWorld);
        most = this.further(most, skin, 0, 1);
      }
      most += shy;
    } else most = this.jointed(skin, hand, size) + shy;
    return whole ? this.forearm(most, skin, size) : most;
  }

  /** The same of a hand whose fingers are bones. */
  private jointed(skin: BodySkin, hand: Object3D, size: number): number {
    let most = Number.NaN;
    for (let i = 0; i < this.fingers.length; i++) {
      const [last, before] = this.fingers[i]!;
      p.setFromMatrixPosition(last.matrixWorld);
      by.setFromMatrixPosition(before.matrixWorld);
      by.sub(p).multiplyScalar(-TIP);
      p.add(by);
      most = this.further(most, skin, FINGER * size, 1);
    }
    for (let i = 0; i < this.knuckles.length; i++) {
      p.setFromMatrixPosition(this.knuckles[i]!.matrixWorld);
      most = this.further(most, skin, KNUCKLE * size, 1);
    }
    p.copy(this.palm).applyMatrix4(hand.matrixWorld);
    most = this.further(most, skin, FINGER * size, 1);
    // The back of the hand, half-way to the wrist.
    p.copy(this.palm).applyMatrix4(hand.matrixWorld);
    p.lerp(by.setFromMatrixPosition(hand.matrixWorld), 0.5);
    return this.further(most, skin, BACK * size, 1);
  }

  /** ... and of its forearm, if that has further to go than `most`. */
  private forearm(most: number, skin: BodySkin, size: number): number {
    const [, elbow, hand] = this.arm;
    for (let i = 0; i < FOREARM.length; i++) {
      const u = FOREARM[i]!;
      by.setFromMatrixPosition(elbow.matrixWorld);
      p.setFromMatrixPosition(hand.matrixWorld);
      p.sub(by).multiplyScalar(u).add(by);
      // (It turns about the elbow: the wrist goes further than the point does.)
      most = this.further(most, skin, THICK[i]! * size, Math.min(2, 1 / u));
    }
    return most;
  }

  private further(most: number, skin: BodySkin, thick: number, times: number): number {
    const d = skin.toSkin(p, this.out, OFF, thick) * times;
    if (Number.isNaN(d) || d <= most) return most;
    q.copy(p).addScaledVector(this.out, d / times - thick);
    return d;
  }

  private size(): number {
    this.arm[0].getWorldPosition(shoulder);
    return this.arm[1].getWorldPosition(p).distanceTo(shoulder) / UPPER;
  }

  /** Bring the palm to `to`. The hand turns with the forearm, so it needs a second look. */
  private bringPalm(): void {
    const hand = this.arm[2];
    for (let i = 0; i < 2; i++) {
      palm.copy(this.palm).applyMatrix4(hand.matrixWorld);
      by.copy(to).sub(palm);
      hand.getWorldPosition(palm);
      bringWrist(this.arm, palm.add(by));
    }
  }

  /** Its upper arm or its head in the body: the back gives way. */
  private keepBack(skin: BodySkin, dt: number): boolean {
    const { lean } = this;
    const [upperArm, elbow] = this.arm;
    const size = this.size();
    let most = 0;
    for (let i = 0; i < UPPER_ARM.length; i++) {
      upperArm.getWorldPosition(by);
      elbow.getWorldPosition(p);
      p.sub(by).multiplyScalar(UPPER_ARM[i]!).add(by);
      const d = skin.toSkin(p, this.out, 0.2, UPPER_THICK * size);
      if (d > most) most = d;
    }
    if (this.head) {
      p.copy(HEAD_AT).multiplyScalar(size);
      this.head.localToWorld(p.divideScalar(by.setFromMatrixScale(this.head.matrixWorld).y));
      const d = skin.toSkin(p, this.out, 0.2, HEAD_THICK * size);
      if (d > most) most = d;
    }
    most = Math.min(most * this.firm, GIVES_WAY * size * dt, lean[0]! + LEANS * size);
    if (!(most > 1e-3)) return false;
    lean[0] = lean[0]! - most;
    lean[1] = Math.min(lean[1]!, lean[0]);
    this.tip(-most);
    return true;
  }

  /** No part of the hand or the forearm is left in the body. */
  private stayOut(skin: BodySkin): void {
    // Only its forearm: the elbow swings clear first, and the hand may stay where it is.
    const hand = this.toSkin(skin, false);
    const whole = this.toSkin(skin, true);
    if (whole > 1e-3 && !(hand > 1e-3)) {
      this.arm[2].getWorldPosition(palm);
      by.copy(this.out).multiplyScalar(ELBOW_OUT * this.firm * this.size());
      bringWrist(this.arm, palm, by);
    }
    for (let i = 0; i < LOOKS; i++) {
      const by = this.toSkin(skin, true, this.shy) * this.firm;
      if (!(by > 1e-3)) return;
      this.arm[2].getWorldPosition(palm);
      bringWrist(this.arm, palm.addScaledVector(this.out, by));
    }
  }

  /** How far the palm has to go to land there. */
  private look(trunk: Trunk, dt: number): void {
    this.arm[0].getWorldPosition(shoulder);
    palm.copy(this.palm).applyMatrix4(this.arm[2].matrixWorld);
    this.aimAt(trunk, dt);
    this.at.copy(to);
    if (trunk.skin) {
      // Put there and taken back: from where the hand is then, its fingers say how far it goes.
      const from = this.start.copy(palm);
      let short = 0;
      upper.copy(this.arm[0].quaternion);
      fore.copy(this.arm[1].quaternion);
      for (let i = 0; i < LOOKS; i++) {
        this.bringPalm();
        const missed = palm.copy(this.palm).applyMatrix4(this.arm[2].matrixWorld).distanceTo(to);
        const by = this.toSkin(trunk.skin, false);
        // (A straight arm may point past the body: then it is short of where it was to go.)
        short = Number.isNaN(by) ? missed : -by;
        if (Number.isNaN(by)) break;
        this.at.copy(q);
        // From where it got to: a straight arm's palm is not there yet.
        to.copy(palm).addScaledVector(this.out, by);
        if (Math.abs(by) < 1e-3) break;
      }
      if (short > 0.004)
        this.lean[1] = Math.min(LEANS * Math.max(1, this.size()), this.lean[0]! + GAIN * short);
      // Whoever it leant towards may walk up to it: it straightens as they come.
      const room = this.at.distanceTo(shoulder) - FOLDS * UPPER * this.size();
      if (room < 0)
        this.lean[1] = Math.max(-LEANS_BACK, Math.min(this.lean[1]!, this.lean[0]! + room));
      this.arm[0].quaternion.copy(upper);
      this.arm[1].quaternion.copy(fore);
      this.arm[0].updateWorldMatrix(false, true);
      palm.copy(from);
    }
    to.addScaledVector(this.out, this.shy);
    this.moved.copy(to).sub(palm);
    this.moved.multiplyScalar(
      Math.min(1, (MOST * Math.max(1, this.size())) / Math.max(1e-6, this.moved.length())),
    );
  }

  /** It was on their skin in the last picture that was not loose; and how far it is off it since (m). */
  private landed = false;
  private off = 0;
  private readonly left = new Vector3();

  /** From where it lay on them back out, over into the blow's own way home as that comes clear of them. */
  private drawOff(share: number, dt: number): void {
    if (this.off === 0) this.left.copy(this.was);
    this.off += DRAWN_OFF * this.size() * dt;
    to.copy(this.palm).applyMatrix4(this.arm[2].matrixWorld);
    this.root.localToWorld(p.copy(this.left)).addScaledVector(this.out, this.off);
    this.moved.copy(p).sub(to);
    this.bring(share, dt, LOOSE_FASTEST);
  }

  private bring(share: number, dt: number, fastest: number): void {
    const hand = this.arm[2];
    to.copy(this.palm).applyMatrix4(hand.matrixWorld).addScaledVector(this.moved, share);
    this.goesNoFaster(fastest * dt);
    this.bringPalm();
  }

  /** `to` is no further than `most` from where the palm was (m, over the ground its body stands on). */
  private goesNoFaster(most: number): boolean {
    by.copy(this.root.worldToLocal(to)).sub(this.was);
    const far = by.length();
    if (far > most) to.copy(this.was).addScaledVector(by, most / far);
    this.root.localToWorld(to);
    return far > most;
  }

  private nearest(bodies: readonly { readonly trunk?: Trunk | null }[]): Trunk | null {
    this.arm[0].getWorldPosition(shoulder);
    let least = NEAR * NEAR;
    let found: Trunk | null = null;
    for (let k = 0; k < bodies.length; k++) {
      const trunk = bodies[k]!.trunk;
      if (!trunk) continue;
      trunk.hips.getWorldPosition(low);
      const d = (low.x - shoulder.x) ** 2 + (low.z - shoulder.z) ** 2;
      if (d >= least) continue;
      least = d;
      found = trunk;
    }
    return found;
  }
}
