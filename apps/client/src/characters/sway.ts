/**
 * Whoever waits their turn is not a statue (#372). In a reviewed film a Hollowed stood for half a second
 * without a millimetre of movement: its idle clip barely breathes. While it stands and does nothing
 * else, its trunk hangs over one side and then the other and turns a little, the head late behind it.
 * It goes forward and back a quarter of the way round from that: the head goes in a flat ring, and has
 * no end where it would stand still. The turn has a length of its own, so nothing repeats that one could see.
 *
 * On the skeleton, over the clips, from the waist up: the feet stay. Allocates nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';

/** How long each wave takes (s). */
const OVER = 2.3;
const ROUND = 3.7;
/** How far over to a side, forward and round the trunk goes, and the head after it (rad). */
const LEANS = 0.065;
const NODS = 0.05;
const TURNS = 0.11;
const HEAD = 0.8;
/** The head is this much later (a share of the wave). */
const LATE = 0.16;
/** It begins and stops this fast (1/s). */
const COMES = 2.5;
const GOES = 9;

const UP = new Vector3(0, 1, 0);
const ahead = new Vector3();
const across = new Vector3();
const whole = new Quaternion();
const turn = new Quaternion();
const parent = new Quaternion();

export class Sway {
  private readonly root: Object3D;
  private readonly back: Object3D;
  private readonly head: Object3D;
  /** [0]: how much of it is on (0..1); [1]: how long it has been at it (s). */
  private readonly state = new Float64Array(2);

  /** `back`: the lowest bone over the hips. `seed`: two side by side do not sway in step. */
  constructor(root: Object3D, back: Object3D, head: Object3D, seed: number) {
    this.root = root;
    this.back = back;
    this.head = head;
    this.state[1] = (seed % 97) * 1.37;
  }

  update(waits: boolean, dt: number): void {
    const { state } = this;
    const rate = waits ? COMES : GOES;
    state[0] = state[0]! + ((waits ? 1 : 0) - state[0]!) * (1 - Math.exp(-rate * dt));
    if (state[0] < 1e-3) return;
    state[1] = state[1]! + dt;
    this.root.updateWorldMatrix(true, true);
    this.root.getWorldQuaternion(whole);
    ahead.set(0, 0, 1).applyQuaternion(whole);
    across.set(1, 0, 0).applyQuaternion(whole);
    this.bend(this.back, 0, 1);
    this.bend(this.head, LATE, HEAD);
  }

  private bend(bone: Object3D, late: number, share: number): void {
    const on = this.state[0]! * share;
    const t = this.state[1]!;
    const wave = 2 * Math.PI * (t / OVER - late);
    const over = Math.sin(wave) * LEANS * on;
    const nod = Math.cos(wave) * NODS * on;
    const round = Math.sin(2 * Math.PI * (t / ROUND - late)) * TURNS * on;
    turn.setFromAxisAngle(ahead, over).multiply(whole.setFromAxisAngle(across, nod));
    turn.multiply(whole.setFromAxisAngle(UP, round));
    // The same turn in its parent's terms.
    bone.parent!.getWorldQuaternion(parent);
    turn.multiply(parent).premultiply(parent.conjugate());
    bone.quaternion.premultiply(turn);
    bone.updateMatrixWorld(true);
  }
}
