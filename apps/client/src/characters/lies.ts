import { type Object3D, Quaternion, Vector3 } from 'three';
import type { Footprint } from '../engine/contact-shadows';
import type { GroundAt } from './ground-contact';

/**
 * A body that lies on the ground as it is (#310). The fall is fitted to level ground where the
 * character stands, and the body comes to lie beside that: on a slope one end hung in the air and
 * the other sank in, and its contact shadow stayed at its feet. As it goes over, the body tilts to
 * the ground it lies on, and the shadow moves under the middle of it and grows as long as it is.
 */

/** How far apart the ground is measured under a body (m, each way from its middle). */
const REACH = 0.45;
/** No steeper than this (rise per metre). */
const STEEPEST = 0.7;
/** The head this far above the hips (m, a grown body): upright, and lying. */
const UPRIGHT = 0.6;
const FLAT = 0.12;
/** How fast it lies down or comes up at most (1/s, towards what the pose says). */
const RATE = 14;
/** A lying body's shade: how much longer than wide. */
const LONG = 2;

const UP = new Vector3(0, 1, 0);
const hips = new Vector3();
const head = new Vector3();
const root = new Vector3();
const normal = new Vector3();
const turn = new Quaternion();

export class Lies {
  /** How far it lies: 0 upright .. 1. */
  share = 0;
  private readonly model: Object3D;
  private readonly hips: Object3D;
  private readonly head: Object3D;
  private readonly stands: Quaternion;

  constructor(model: Object3D, hipsBone: Object3D, headBone: Object3D) {
    this.model = model;
    this.hips = hipsBone;
    this.head = headBone;
    this.stands = model.quaternion.clone();
  }

  /** After the ground contact has placed the model (it owns `position.y`). `down`: it falls or lies. */
  update(down: boolean, groundAt: GroundAt, dt: number): void {
    if (!down && this.share === 0) return;
    const { model } = this;
    // (As last drawn: a frame ago is near enough for the ground.)
    hips.setFromMatrixPosition(this.hips.matrixWorld);
    head.setFromMatrixPosition(this.head.matrixWorld);
    const parent = model.parent!;
    root.setFromMatrixPosition(parent.matrixWorld);
    const size = parent.matrixWorld.elements[5]!;
    const u = Math.min(1, Math.max(0, ((head.y - hips.y) / size - FLAT) / (UPRIGHT - FLAT)));
    const to = down ? 1 - u * u * (3 - 2 * u) : 0;
    this.share += (to - this.share) * (1 - Math.exp(-RATE * dt));
    if (!down && this.share < 0.002) this.share = 0;
    model.quaternion.copy(this.stands);
    if (!groundAt || this.share === 0) return;
    const x = (hips.x + head.x) / 2;
    const z = (hips.z + head.z) / 2;
    const ground = groundAt(x, z);
    const slopeX = steep((groundAt(x + REACH, z) - groundAt(x - REACH, z)) / (2 * REACH));
    const slopeZ = steep((groundAt(x, z + REACH) - groundAt(x, z - REACH)) / (2 * REACH));
    if (!Number.isFinite(ground)) return;
    normal.set(-slopeX, 1, -slopeZ).normalize();
    normal.applyQuaternion(parent.getWorldQuaternion(turn).invert());
    turn.setFromUnitVectors(UP, normal);
    model.quaternion.identity().slerp(turn, this.share).multiply(this.stands);
    // Tilted about where it stands, it comes to lie on the ground under its middle.
    const under = ground - root.y - slopeX * (x - root.x) - slopeZ * (z - root.z);
    model.position.y += (Math.min(0.6, Math.max(-0.6, under)) / size) * this.share;
  }

  /** The shade under it, from the one between its feet. */
  footprint(groundAt: GroundAt, out: Footprint): void {
    const w = this.share;
    out.long = 1;
    if (w === 0) return;
    hips.setFromMatrixPosition(this.hips.matrixWorld);
    head.setFromMatrixPosition(this.head.matrixWorld);
    out.alongX = head.x - hips.x;
    out.alongZ = head.z - hips.z;
    out.long = 1 + (LONG - 1) * w;
    // (The hips themselves: the legs lie on the other side of them.)
    out.x += (hips.x - out.x) * w;
    out.z += (hips.z - out.z) * w;
    if (groundAt) out.ground = groundAt(out.x, out.z);
    out.height *= 1 - w;
  }
}

const steep = (s: number) => (Number.isFinite(s) ? Math.min(STEEPEST, Math.max(-STEEPEST, s)) : 0);
