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
import { Lately } from './lately';

/** How fast, over the ground or under the body, whichever is less, at a person's size (m/s): in a blow, and else. */
const IN_BLOW = 9.8;
const CALM = 6.9;
/** From fully drawn back until the follow-through is done (phases of a swing). */
const STRIKES = [0.45, 2.05] as const;
/** Further than this in a frame (m) the body was put somewhere else. */
const JUMP = 0.8;
/** Two looks: the back is no straight line from its lowest bone to the head. */
const LOOKS = 2;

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
  /** Where the head was drawn: in the world, and from the body. */
  private readonly was = new Lately();

  constructor(root: Object3D, back: Object3D, head: Object3D) {
    this.root = root;
    this.back = back;
    this.head = head;
  }

  /** `on`: it is on its feet, and is to be held to it; `phase`: how far its own blow is (4: none); `holds`: else it only looks. */
  update(dt: number, on: boolean, phase: number, holds = true): void {
    const { root, was } = this;
    this.back.updateWorldMatrix(true, true);
    head.setFromMatrixPosition(this.head.matrixWorld);
    root.worldToLocal(local.copy(head));
    if (!was.empty) {
      was.before(stood);
      if (!on || Math.hypot(head.x - stood.x, head.z - stood.z) > JUMP) was.forget();
    }
    was.age(dt);
    if (!was.empty && holds) {
      const blow = phase >= STRIKES[0] && phase < STRIKES[1];
      const most = (blow ? IN_BLOW : CALM) * was.recall(stood, under);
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
    if (on) was.put(head, local);
  }
}
