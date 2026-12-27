/**
 * A blow caught on the guard drives it down and back against the chest, and it springs up again
 * (#310). Both arms turn about the line through the shoulders, so the hands and the weapon between
 * them keep together. On the skeleton, over whatever poses it; allocates nothing.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';

/** How far a full blow drives it (rad), how hard it springs back (1/s) and how fast it settles. */
const DRIVEN = 0.62;
const RATE = 17;
const DAMPING = 0.6;
/** The speed that sends the spring to `DRIVEN`. */
const KICK = (DRIVEN * RATE) / 0.5;
/** Several blows on top of each other drive it no further (rad), and up past its place no more. */
const MOST = 0.75;
const PAST = 0.12;
const STEP = 1 / 120;
const STILL = 2e-3;

const line = new Vector3();
const from = new Vector3();
const turn = new Quaternion();
const parent = new Quaternion();

export class GuardShock {
  private readonly right: Object3D;
  private readonly left: Object3D;
  /** [0]: how far it is driven (rad). [1]: how fast that changes. */
  private readonly state = new Float64Array(2);

  /** The two upper arms. */
  constructor(right: Object3D, left: Object3D) {
    this.right = right;
    this.left = left;
  }

  get active(): boolean {
    return this.state[0] !== 0 || this.state[1] !== 0;
  }

  /** A blow of `strength` 0..1 was caught. */
  hit(strength: number): void {
    this.state[1] = Math.min(KICK, Math.max(0, this.state[1]!) + KICK * strength);
  }

  update(dt: number): void {
    const { state, right, left } = this;
    if (!this.active) return;
    for (let t = dt; t > 1e-6; t -= STEP) {
      const h = Math.min(STEP, t);
      state[1] = (state[1]! - RATE * RATE * h * state[0]!) / (1 + 2 * DAMPING * RATE * h);
      state[0] = Math.min(MOST, Math.max(-PAST, state[0]! + state[1]! * h));
    }
    if (Math.abs(state[0]!) < STILL && Math.abs(state[1]!) < STILL * RATE) {
      state.fill(0);
      return;
    }
    right.updateWorldMatrix(true, false);
    left.updateWorldMatrix(true, false);
    line.setFromMatrixPosition(right.matrixWorld).sub(from.setFromMatrixPosition(left.matrixWorld));
    // About the way to the right, forwards goes down.
    turn.setFromAxisAngle(line.normalize(), -state[0]!);
    this.by(right);
    this.by(left);
  }

  private by(arm: Object3D): void {
    if (!arm.parent) return;
    arm.parent.getWorldQuaternion(parent);
    arm.quaternion.premultiply(parent).premultiply(turn).premultiply(parent.conjugate());
    arm.updateMatrixWorld(true);
  }
}
