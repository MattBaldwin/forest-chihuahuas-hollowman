/**
 * Someone who was struck does not stand as if nothing had happened (#310): once the reaction is over
 * the foot that gave way stays back, the knees stay bent and the body turned a little, one way or
 * the other as the blow had it. After a while with no more blows it steps home.
 *
 * On the skeleton, over whatever poses it. Allocates nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import type { LegRig } from './leg-rig';

/** How long the foot takes back, and home again (s). */
const STEP_SECONDS = 0.24;
/** The hips follow it so much later (s): they have a blow to come out of yet. */
const HIPS_AFTER = 0.1;
/** It stands like this for so long after the last blow (s). */
const STANDS = 2.6;
/** ... and for so long after its own guard has come down (s). */
const AFTER_HOLD = 0.3;
/** How far the foot goes back and out (m), and how high on the way. */
const BACK = 0.17;
const OUT = 0.05;
const LIFT = 0.05;
/** The hips: lower and further back (m), and turned towards that foot (rad). */
const LOWER = 0.035;
const BACKWARDS = 0.05;
const TURN = 0.2;
/** Anything else for the legs to do, and it lets go this fast (1/s). */
const LET_GO = 9;

const by = new Vector3();
const back = new Vector3();
const out = new Vector3();
const side = new Vector3();
const facing = new Quaternion();

export class OnGuard {
  private readonly root: Object3D;
  private readonly rig: LegRig;
  private foot: 0 | 1 = 0;
  /**
   * It goes back from so long after the blow until then (s): in the very step that brings it home from that
   * (`HitStep`). On a clock of its own it came all the way home, and went out again by 17 cm at once.
   */
  private from = 0;
  private until = STEP_SECONDS;
  /** That step has it in the air already. */
  private carried = false;
  /** [0]: since the last blow (s). [1]: how far the foot is back (0..1). [2]: how much is drawn. [3]: how far the hips are (0..1). */
  private readonly state = new Float64Array([Infinity, 0, 0, 0]);

  constructor(root: Object3D, rig: LegRig) {
    this.root = root;
    this.rig = rig;
  }

  get active(): boolean {
    return this.state[0]! < STANDS + STEP_SECONDS || this.state[1]! > 0 || this.state[3]! > 0;
  }

  /** A blow landed; `foot` gave way, and comes home `from` then until `to` (s after it). Already on guard, it stays as it stands. */
  hit(foot: 0 | 1, [from, to]: readonly [from: number, to: number, ...rest: unknown[]]): void {
    const { state } = this;
    // (On its way there as the next one lands, it has yet to stand like this.)
    if (state[1]! > 0 && !this.carried) {
      state[0] = this.from;
      return;
    }
    if (state[1] === 0) this.foot = foot;
    this.from = from;
    this.until = to;
    this.carried = true;
    state[0] = 0;
  }

  /** The blow just landed was a heavy one: the foot comes home later. */
  stagger([from, to]: readonly [from: number, to: number, ...rest: unknown[]]): void {
    if (!this.carried || this.state[0]! > this.from) return;
    this.from = from;
    this.until = to;
  }

  /** Holding its guard up it stands like this too, for as long as that lasts. */
  hold(): void {
    const { state } = this;
    if (state[1] === 0 && state[0]! >= STANDS) {
      this.foot = 1;
      this.carried = false;
    }
    if (state[0]! >= STANDS - AFTER_HOLD) state[0] = STANDS - AFTER_HOLD;
  }

  /** A blow of its own has the body: it comes back to this little by little, not in one picture. */
  waits(): void {
    this.state[2] = 0;
  }

  /** `free`: it stands, with nothing else for its legs to do. */
  update(dt: number, free: boolean): void {
    const { state, rig } = this;
    if (!this.active) return;
    state[0] = state[0]! + dt;
    const t = state[0]!;
    if (!free) {
      state[2] = Math.max(0, state[2]! - LET_GO * dt);
      if (state[2] === 0) {
        // The next time it stands it is not back on guard for a blow long past.
        state[1] = state[3] = 0;
        if (t > this.from) state[0] = Infinity;
        return;
      }
    } else state[2] = Math.min(1, state[2]! + LET_GO * dt);
    if (free) {
      const goes = t > this.from && t < STANDS;
      const takes = goes && this.carried ? this.until - this.from : STEP_SECONDS;
      state[1] = Math.min(1, Math.max(0, state[1]! + ((goes ? 1 : -1) * dt) / takes));
      if (state[1] === 1) this.carried = false;
      const sinks = goes && t > this.from + HIPS_AFTER;
      state[3] = Math.min(1, Math.max(0, state[3]! + ((sinks ? 1 : -1) * dt) / STEP_SECONDS));
    }
    const u = state[1]!;
    const sunk = state[3]!;
    if (u === 0 && sunk === 0) return;
    const w = u * u * (3 - 2 * u) * state[2]!;
    const sinks = sunk * sunk * (3 - 2 * sunk) * state[2]!;
    rig.hips.updateWorldMatrix(true, true);
    for (let i = 0; i < 2; i++) rig.legs[i]![2].getWorldPosition(rig.goal(i));
    back.set(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(facing));
    const goal = rig.goal(this.foot);
    // Out: away from the other foot.
    out
      .copy(goal)
      .sub(rig.goal(this.foot ? 0 : 1))
      .setY(0);
    out.addScaledVector(back, -out.dot(back));
    if (out.lengthSq() > 1e-6) out.normalize();
    const turn = side.set(back.z, 0, -back.x).dot(out) > 0 ? -TURN : TURN;
    by.copy(back).multiplyScalar(BACKWARDS * sinks);
    by.y = -LOWER * sinks;
    rig.moveHips(by, turn * sinks);
    goal.addScaledVector(back, BACK * w).addScaledVector(out, OUT * w);
    if (!this.carried) goal.y += LIFT * Math.sin(Math.PI * u) * state[2]!;
    for (let i = 0; i < 2; i++) rig.reach(rig.legs[i]!, rig.goal(i));
  }
}
