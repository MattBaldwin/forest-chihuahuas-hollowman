import { type Object3D, Vector3 } from 'three';
import type { Footprint } from '../engine/contact-shadows';
import type { GroundAt } from './ground-contact';

/**
 * The contact shadow of a body that lies (#372). It is drawn between the feet; under one struck
 * down that left it beside the body, which looked as if it hovered. As the body goes over, the
 * shadow moves under the hips and grows as long as it lies.
 */

/** The head this far above the hips (m, a grown body): upright, and lying. */
const UPRIGHT = 0.6;
const FLAT = 0.12;
/** How fast it follows the pose (1/s). */
const RATE = 14;
/** A lying body's shade: how much longer than wide. */
const LONG = 2;

const hips = new Vector3();
const head = new Vector3();

export class Lies {
  /** How far it lies: 0 upright .. 1. */
  share = 0;
  private readonly hips: Object3D;
  private readonly head: Object3D;

  constructor(hipsBone: Object3D, headBone: Object3D) {
    this.hips = hipsBone;
    this.head = headBone;
  }

  /** `down`: it falls or lies; `size`: how tall it is drawn, a person being 1. */
  update(down: boolean, size: number, dt: number): void {
    if (!down && this.share === 0) return;
    hips.setFromMatrixPosition(this.hips.matrixWorld);
    head.setFromMatrixPosition(this.head.matrixWorld);
    const u = Math.min(1, Math.max(0, ((head.y - hips.y) / size - FLAT) / (UPRIGHT - FLAT)));
    const to = down ? 1 - u * u * (3 - 2 * u) : 0;
    this.share += (to - this.share) * (1 - Math.exp(-RATE * dt));
    if (!down && this.share < 0.002) this.share = 0;
  }

  /** The shade under it, from the one between its feet. */
  footprint(groundAt: GroundAt, out: Footprint): void {
    const w = this.share;
    if (w === 0) return;
    hips.setFromMatrixPosition(this.hips.matrixWorld);
    head.setFromMatrixPosition(this.head.matrixWorld);
    out.alongX = head.x - hips.x;
    out.alongZ = head.z - hips.z;
    out.long = 1 + (LONG - 1) * w;
    out.x += (hips.x - out.x) * w;
    out.z += (hips.z - out.z) * w;
    if (groundAt) out.ground = groundAt(out.x, out.z);
    out.height *= 1 - w;
  }
}
