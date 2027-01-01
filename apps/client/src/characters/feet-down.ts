/**
 * One who claws at somebody has both feet on the ground once the blow has landed (#310). The recorded
 * blow lifts the one behind there and puts it back a hand's breadth on: a tenth of a second in the
 * recording, but its way back is stretched to the enemy's own pause, and it stood on one leg with the
 * other thigh level for half a second, struck or not. Here that foot stays where it stood until the
 * recording has it down again, and takes up what the two then differ by with its next step.
 *
 * On the skeleton, before what a blow it takes does to the feet. Allocates nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import { setWorldRotation } from './ik';
import type { LegRig } from './leg-rig';

/** An ankle this much higher than where it stands (m, on a person) is in the air. */
const LIFTS = 0.02;
/** What is left between it and the recording goes in so long (s), over a step so high (m). */
const STEPS_FOR = 0.16;
/** ... and in so long once it walks: let go at once, the foot sprang after the body. */
const GOES_FOR = 0.12;
/** Or so long for each radian its sole has to turn (s): a quarter turn is no faster than a step. */
const TURNS_FOR = 0.15;
const LIFT = 0.05;
/** Less than this (m) is not worth a step: it goes as the foot stands. */
const NEAR = 0.02;

const at = new Vector3();
const facing = new Quaternion();
const turn = new Quaternion();
const sole = new Quaternion();

export class FeetDown {
  private readonly root: Object3D;
  private readonly rig: LegRig;
  /** Where each foot stands and how its sole lies, from the body. */
  private readonly stands = [new Vector3(), new Vector3()] as const;
  private readonly lies = [new Quaternion(), new Quaternion()] as const;
  private readonly holds = [false, false];
  /** How far it is through the step after (s). */
  private readonly steps = new Float64Array(2);
  /** How long that one takes for what its sole has to turn (s). */
  private readonly lasts = new Float64Array(2);

  constructor(root: Object3D, rig: LegRig) {
    this.root = root;
    this.rig = rig;
  }

  get active(): boolean {
    return this.holds[0]! || this.holds[1]!;
  }

  drop(): void {
    this.holds[0] = this.holds[1] = false;
  }

  /** `back`: its blow has landed and it is on its way out of it. `next`: its next one has begun. `goes`: it walks. */
  update(dt: number, back: boolean, next: boolean, goes = false): void {
    if (!back && !this.active) return;
    const { root, rig } = this;
    root.updateWorldMatrix(true, true);
    root.getWorldQuaternion(facing);
    let moves = false;
    for (let i = 0; i < 2; i++) {
      const foot = rig.legs[i]![2];
      const goal = rig.goal(i);
      foot.getWorldPosition(goal);
      at.copy(goal);
      root.worldToLocal(at);
      const stands = this.stands[i]!;
      if (!this.holds[i]) {
        if (!back) continue;
        // (It stands from the first picture on: the blow has just come down on both.)
        this.holds[i] = true;
        this.steps[i] = 0;
        stands.copy(at);
        foot.getWorldQuaternion(this.lies[i]!).premultiply(turn.copy(facing).conjugate());
        continue;
      }
      moves = true;
      const off = Math.hypot(at.x - stands.x, at.z - stands.z);
      // (One foot after the other.)
      const waits = !goes && this.steps[i] === 0 && this.steps[1 - i]! > 0 && this.holds[1 - i]!;
      if (back || waits || (!next && !goes && at.y > stands.y + LIFTS)) {
        this.steps[i] = 0;
        at.copy(stands);
      } else {
        // Down again, and the blow is over: home, in a step if it is far enough.
        foot.getWorldQuaternion(sole);
        turn.copy(facing).multiply(this.lies[i]!);
        if (this.steps[i] === 0) this.lasts[i] = turn.angleTo(sole) * TURNS_FOR;
        this.steps[i] = this.steps[i]! + dt;
        const u = Math.min(
          1,
          this.steps[i]! / Math.max(goes ? GOES_FOR : STEPS_FOR, this.lasts[i]!),
        );
        const y = at.y;
        const left = 1 - u * u * (3 - 2 * u);
        at.lerp(stands, left);
        // (The sole turns with it: let go at the first picture, the shoe stood a quarter turn round.)
        setWorldRotation(foot, sole.slerp(turn, left));
        at.y = Math.max(y, at.y) + (off > NEAR ? LIFT * Math.sin(Math.PI * u) : 0);
        if (u >= 1) this.holds[i] = false;
      }
      root.localToWorld(goal.copy(at));
      if (this.steps[i] === 0) setWorldRotation(foot, turn.copy(facing).multiply(this.lies[i]!));
    }
    if (moves) for (let i = 0; i < 2; i++) rig.reach(rig.legs[i]!, rig.goal(i));
  }
}
