/**
 * The feet under a blow that steps in from a stand (#310). The sim carries the body to its target;
 * a walk cycle for that short way swaps the feet, which no one striking does. Here the foot that
 * stands stays where it is in the world, the heel coming up as the body leaves it behind, and the
 * one that steps lands where the body will need it: the stance opens into a lunge by as much as the
 * body travels.
 *
 * Works over the swing's own pose, on the skeleton alone, and allocates nothing.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import type { LegRig } from './leg-rig';
import { setWorldRotation } from './ik';
import type { SwingLayer } from './swing-layer';

/** The body got somewhere else than by stepping: nothing to hold on to (m in a frame). */
const JUMP = 0.5;
/** The body is trusted to go on no further than this after a foot has landed (m): it may stop. */
const GOES_ON = 0.12;
/** How fast the feet come back under a body that has stopped swinging (1/s). */
const LET_GO = 12;
/** The hips sink no further than this for the feet to reach (m). */
const DEEPEST = 0.12;
/** ... and go down and up no faster than this (m/s): a foot out of reach is dragged along instead. */
const SINKS = 1.5;
/** ... up again a little quicker. */
const RISES = 1;
/** A foot this far behind the hips (m) starts to lift its heel: by this much per metre, at most. */
const HEEL_FROM = 0.3;
const HEEL_PER_METRE = 2;
const HEEL_MOST = 0.6;
/** The legs are the swing's alone from this share of them on. */
const ALL = 0.98;
/** As a blow goes through, the hips are no further than this from over the feet (m). */
const OVER_FEET = 0.17;
/** ... and come back over them no faster than this (m/s). */
const COMES_BACK = 0.9;
/**
 * Once a blow has gone through, the back foot is drawn in until the toes are this far apart, front to back (m):
 * left where it pushed off, it held the body in the splits until the clip's next step, a second on.
 */
const DRAWN_IN = 0.64;
/** ... and no further behind the hips than this (m), or the leg is one straight line under a body gone on. */
const BEHIND_HIPS = 0.25;
const DRAWS_FROM = 0.5;
/** (Still, as the next blow of a chain draws back.) */
const DRAWS_UNTIL = 0.45;
/** ... no faster than this (m/s), and it gets going, and slows down, by this much (m/s², 1/s). */
const DRAWS = 1.4;
/** ... and while the blow lands and goes through, a foot that slides is seen: slower (m/s). */
const DRAWS_IN_BLOW = 0.55;
const DRAWS_ON = 25;
const DRAWS_OUT = 12;
/** ... a low step, not a slide: this far off the ground (m), at this speed (m/s) and above. */
const STEPS_OVER = 0.018;
const LIFTED_AT = 0.6;
/** From the ankle to the ball of the foot: ahead and down (m). */
const BALL = 0.15;
const ANKLE = 0.08;

const here = new Vector3();
const ahead = new Vector3();
const side = new Vector3();
const by = new Vector3();
const inward = new Vector3();
const hips = new Vector3();
const ball = new Vector3();
const toe = new Vector3();
const turn = new Quaternion();
const sole = new Quaternion();

const between = (a: number, b: number, v: number): number => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

const ease = (u: number): number => {
  const v = Math.min(1, Math.max(0, (u - 0.12) / 0.76));
  return v * v * (3 - 2 * v);
};

export class LungeFeet {
  private readonly was = new Vector3();
  private seen = false;
  /** Each foot's place in the world from where the swing has it, and that as its step began. */
  private readonly off = [new Vector3(), new Vector3()] as const;
  private readonly from = [new Vector3(), new Vector3()] as const;
  private readonly stepping = [false, false];
  /** Where each toe was drawn last (world), and since when a blow has been drawn without a break. */
  private readonly toes = [new Vector3(), new Vector3()] as const;
  private drawn = false;
  /** How fast the back foot is being drawn in (m/s). */
  private draws = 0;
  /** Which foot that is (-1: neither). */
  private back = -1;
  /** How far the hips are down for the feet (m). */
  private sunk = 0;
  /** How far they are brought back over the feet (m). */
  private readonly brought = new Vector3();

  private readonly root: Object3D;
  private readonly rig: LegRig;

  private readonly soles: readonly Vector3[] | null;

  /** `soles`: the toe end of each, in its foot's own frame. */
  constructor(root: Object3D, rig: LegRig, soles: readonly Vector3[] | null = null) {
    this.root = root;
    this.rig = rig;
    this.soles = soles;
  }

  /** Once a frame, over the swing's pose. `dt`: the world's time, the body moves through a pause. */
  update(swings: SwingLayer, dt: number): void {
    const { rig, off } = this;
    this.root.getWorldPosition(here);
    by.copy(here).sub(this.was).setY(0);
    this.was.copy(here);
    if (!this.seen || by.lengthSq() > JUMP * JUMP) by.set(0, 0, 0);
    this.seen = true;
    const steps = swings.lunge;
    if (swings.playing) rig.hips.updateWorldMatrix(true, true);
    this.back = this.drawIn(swings.drawnPhase, steps !== null, dt);
    let most = 0;
    for (let i = 0; i < 2; i++) {
      const o = off[i]!;
      if (!steps) {
        this.stepping[i] = false;
        if (o.lengthSq() > 0) o.multiplyScalar(Math.exp(-LET_GO * dt));
        if (o.lengthSq() < 1e-6) o.set(0, 0, 0);
      } else {
        const list = i === 0 ? steps.l : steps.r;
        const phase = swings.drawnPhase;
        let n = 0;
        while (n < list.length && phase >= list[n]![1]) n++;
        const step = list[n];
        const up = step !== undefined && phase > step[0];
        if (up) {
          if (!this.stepping[i]) this.from[i]!.copy(o);
          const u = ease((phase - step[0]) / (step[1] - step[0]));
          // The body still travels after the foot is down: it lands that much ahead.
          const going = by.length();
          const left =
            dt > 0 && step[1] < 1
              ? Math.min(
                  (swings.untilContact * (1 - step[1])) / dt,
                  GOES_ON / Math.max(1e-6, going),
                )
              : 0;
          o.copy(this.from[i]!)
            .multiplyScalar(1 - u)
            .addScaledVector(by, left * u);
        } else if (this.soles && this.drawn && swings.legWeight > ALL) {
          // It stands: whatever moves the pose (another reach, a turn), the toe stays.
          toe.copy(this.soles[i]!);
          rig.legs[i]![2].localToWorld(toe);
          o.copy(this.toes[i]!).sub(toe).setY(0);
          if (i === this.back)
            o.addScaledVector(
              inward
                .copy(this.toes[1 - i]!)
                .sub(this.toes[i]!)
                .setY(0)
                .normalize(),
              this.draws * dt,
            );
        } else o.sub(by);
        this.stepping[i] = up;
      }
      most = Math.max(most, o.lengthSq());
    }
    const share = swings.legWeight || (steps ? 0 : 1);
    if (most >= 1e-6 && share >= 1e-3) this.move(share, SINKS * dt);
    else this.sunk = 0;
    if (swings.playing) this.balance(dt, swings.drawnPhase, swings.legWeight, steps !== null);
    else this.brought.set(0, 0, 0);
    this.drawn = swings.playing;
    if (!this.drawn || !this.soles) return;
    for (let i = 0; i < 2; i++) {
      const foot = rig.legs[i]![2];
      foot.updateWorldMatrix(true, false);
      foot.localToWorld(this.toes[i]!.copy(this.soles[i]!));
    }
  }

  /** Which foot is drawn in after the body (-1: neither), its speed brought up to this frame. */
  private drawIn(phase: number, lunges: boolean, dt: number): number {
    const [l, r] = this.toes;
    ahead.set(0, 0, -1).applyQuaternion(this.root.getWorldQuaternion(turn));
    const apart = ahead.x * (r.x - l.x) + ahead.z * (r.z - l.z);
    const on = lunges && this.drawn && (phase > DRAWS_FROM || phase < DRAWS_UNTIL);
    const behind = apart > 0 ? l : r;
    this.rig.hips.getWorldPosition(hips);
    const trails = ahead.x * (hips.x - behind.x) + ahead.z * (hips.z - behind.z);
    const over = Math.max(0, Math.abs(apart) - DRAWN_IN, trails - BEHIND_HIPS);
    const wants = on
      ? Math.min(phase > 0.9 && phase < 2.6 ? DRAWS_IN_BLOW : DRAWS, over * DRAWS_OUT)
      : 0;
    this.draws = Math.min(wants, this.draws + DRAWS_ON * dt);
    if (this.draws <= 0) return -1;
    return apart > 0 ? 0 : 1;
  }

  /** A body out in front of both its feet falls: the hips come back over them. */
  private balance(dt: number, phase: number, share: number, lunges: boolean): void {
    const { rig } = this;
    const on = (lunges ? share : 0) * between(1, 1.33, phase) * (1 - between(2, 2.6, phase));
    const { brought } = this;
    if (on < 1e-3 && brought.lengthSq() === 0) return;
    rig.hips.updateWorldMatrix(true, true);
    const l = rig.legs[0]![2].getWorldPosition(rig.goal(0));
    const r = rig.legs[1]![2].getWorldPosition(rig.goal(1));
    by.addVectors(l, r).multiplyScalar(0.5).sub(rig.hips.getWorldPosition(hips)).setY(0);
    const off = by.length();
    by.multiplyScalar((on * Math.max(0, off - OVER_FEET)) / Math.max(off, 1e-4)).sub(brought);
    brought.addScaledVector(by, Math.min(1, (COMES_BACK * dt) / Math.max(by.length(), 1e-6)));
    if (brought.lengthSq() < 1e-8) return;
    rig.moveHips(by.copy(brought), 0);
    for (let i = 0; i < 2; i++) rig.reach(rig.legs[i]!, rig.goal(i));
  }

  /** Put the feet where they are to be, `share` of the way. */
  private move(share: number, faster: number): void {
    const { rig, off } = this;

    ahead.set(0, 0, -1).applyQuaternion(this.root.getWorldQuaternion(turn));
    rig.hips.updateWorldMatrix(true, true);
    rig.hips.getWorldPosition(hips);
    let sink = 0;
    for (let i = 0; i < 2; i++) {
      const foot = rig.legs[i]![2];
      const to = foot.getWorldPosition(rig.goal(i)).addScaledVector(off[i]!, share);
      if (i === this.back) to.y += STEPS_OVER * share * Math.min(1, this.draws / LIFTED_AT);
      const behind = by.copy(hips).sub(to).dot(ahead);
      const held = Math.min(1, off[i]!.length() / 0.15) * share;
      const heel = Math.min(HEEL_MOST, Math.max(0, behind - HEEL_FROM) * HEEL_PER_METRE) * held;
      if (heel > 0) {
        // Up on the ball of the foot, which stays where it is.
        if (this.soles)
          foot.localToWorld(ball.copy(this.soles[i]!)).sub(foot.getWorldPosition(toe));
        else ball.copy(ahead).multiplyScalar(BALL).setY(-ANKLE);
        // (Over its own length: rolled to the front, one that points aside would bring it no nearer.)
        side.copy(ball).setY(0).normalize();
        side.set(-side.z, 0, side.x);
        turn.setFromAxisAngle(side, -heel);
        to.add(ball).sub(ball.applyQuaternion(turn));
        setWorldRotation(foot, foot.getWorldQuaternion(sole).premultiply(turn));
        foot.updateMatrixWorld(true);
      }
      sink = Math.max(sink, rig.beyond(rig.legs[i]!, to));
    }
    const deepest = Math.min(DEEPEST, this.sunk + faster);
    this.sunk = Math.max(0, this.sunk - faster * RISES, Math.min(deepest, sink));
    if (this.sunk > 0) rig.moveHips(by.set(0, -this.sunk, 0), 0);
    for (let i = 0; i < 2; i++) {
      const to = rig.goal(i);
      if (sink > deepest) this.drag(i, to, share);
      rig.reach(rig.legs[i]!, to);
    }
  }

  /** A foot the body has gone too far from follows along the ground, as far as it must. */
  private drag(i: number, to: Vector3, share: number): void {
    const leg = this.rig.legs[i]!;
    const over = this.rig.beyond(leg, to);
    if (over <= 0) return;
    leg[0].getWorldPosition(hips);
    const flat = Math.hypot(hips.x - to.x, hips.z - to.z);
    const down = hips.y - to.y;
    // `beyond` is how much the hips are too high: the leg reaches this far across from here.
    const length = Math.hypot(flat, down - over);
    const reach = Math.sqrt(Math.max(0, length * length - down * down));
    by.copy(hips)
      .sub(to)
      .setY(0)
      .multiplyScalar(1 - reach / Math.max(1e-6, flat));
    to.add(by);
    this.off[i]!.addScaledVector(by, 1 / share);
  }
}
