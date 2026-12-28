/**
 * How fast a head goes (#372). Drawing back for a blow, coming out of the last pose, reeling from a hit
 * and stepping to keep its feet are each as fast as a body can be; two or three of them on the same frame
 * threw the head a third of a metre between two pictures. Here it goes no further in the time of a
 * picture than in the recorded blows, whatever they add up to, and the back makes up the rest over the
 * next frames.
 *
 * On the skeleton, after `BodyPace`, before anything that brings a hand or a weapon somewhere. Allocates
 * nothing.
 */
import { type Object3D, Vector3 } from 'three';
import { aimBone } from './ik';

/** How fast, over the ground or under the body, whichever is less, at a person's size (m/s): in a blow, and else. */
const IN_BLOW = 9.8;
const CALM = 6.9;
/** From fully drawn back until the follow-through is done (phases of a swing). */
const STRIKES = [0.45, 2.05] as const;
/** Over this long (s): a shorter burst is nothing the eye sees. */
const PICTURE = 1 / 30;
/** Further than this in a frame (m) the body was put somewhere else. */
const JUMP = 0.8;
/** Two looks: the back is no straight line from its lowest bone to the head. */
const LOOKS = 2;
/** So many frames are remembered; of each: how long ago (s), in the world, from the body. */
const FRAMES = 12;
const STRIDE = 7;

const head = new Vector3();
const local = new Vector3();
const from = new Vector3();
const to = new Vector3();
const stood = new Vector3();
const under = new Vector3();

export class HeadPace {
  private readonly root: Object3D;
  private readonly back: Object3D;
  private readonly head: Object3D;
  /** Where the head was drawn on the last frames, one after the other round and round. */
  private readonly past = new Float64Array(FRAMES * STRIDE);
  private last = 0;
  private known = 0;

  constructor(root: Object3D, back: Object3D, head: Object3D) {
    this.root = root;
    this.back = back;
    this.head = head;
  }

  /** `on`: it is on its feet, and is to be held to it; `phase`: how far its own blow is (4: none). */
  update(dt: number, on: boolean, phase: number): void {
    const { root, past } = this;
    this.back.updateWorldMatrix(true, true);
    head.setFromMatrixPosition(this.head.matrixWorld);
    root.worldToLocal(local.copy(head));
    if (this.known > 0) {
      const k = this.last * STRIDE;
      const jump = Math.hypot(head.x - past[k + 1]!, head.z - past[k + 3]!);
      if (!on || jump > JUMP) this.known = 0;
    }
    for (let i = 0; i < this.known; i++) past[i * STRIDE]! += dt;
    if (this.known > 0) {
      const time = this.before();
      const blow = phase >= STRIKES[0] && phase < STRIKES[1];
      const most = (blow ? IN_BLOW : CALM) * time;
      // (Its size is on what carries the root.)
      const e = root.matrixWorld.elements;
      const world = head.distanceTo(stood) / Math.hypot(e[4]!, e[5]!, e[6]!);
      const body = local.distanceTo(under);
      if (Math.min(world, body) > most) {
        if (world < body) to.copy(head).lerp(stood, 1 - most / world);
        else root.localToWorld(to.copy(local).lerp(under, 1 - most / body));
        for (let i = 0; i < LOOKS; i++) {
          from.setFromMatrixPosition(this.back.matrixWorld);
          aimBone(this.back, from, head, to);
          this.back.updateWorldMatrix(false, true);
          head.setFromMatrixPosition(this.head.matrixWorld);
        }
        root.worldToLocal(local.copy(head));
      }
    }
    if (!on) return;
    this.last = this.known > 0 ? (this.last + 1) % FRAMES : 0;
    this.known = Math.min(FRAMES, this.known + 1);
    const k = this.last * STRIDE;
    past[k] = 0;
    head.toArray(past as unknown as number[], k + 1);
    local.toArray(past as unknown as number[], k + 4);
  }

  /** Where it was a picture ago (or on the frame before, if that is longer), to `stood` and `under`; how long ago (s). */
  private before(): number {
    const { past } = this;
    let k = this.last;
    let newer = k;
    for (let i = 1; i < this.known && past[k * STRIDE]! < PICTURE - 1e-6; i++) {
      newer = k;
      k = (k + FRAMES - 1) % FRAMES;
    }
    const a = k * STRIDE;
    stood.fromArray(past as unknown as number[], a + 1);
    under.fromArray(past as unknown as number[], a + 4);
    const old = past[a]!;
    if (newer === k || old <= PICTURE) return Math.max(old, 1e-4);
    const b = newer * STRIDE;
    const share = (old - PICTURE) / (old - past[b]!);
    stood.lerp(to.fromArray(past as unknown as number[], b + 1), share);
    under.lerp(to.fromArray(past as unknown as number[], b + 4), share);
    return PICTURE;
  }
}
