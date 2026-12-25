/**
 * A body struck gives way along the blow and springs back (#310): the spine, neck and head bend
 * away from where it came from, each a little later than the one below. It plays over any
 * animation and from any direction, so a hit always reads as coming from where it came from.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';

/** How hard the spring pulls back (1/s) and how fast it settles (1 = without swinging past). */
const RATE = 19;
const DAMPING = 0.5;
/** Bones from the waist up: share of the bend, and how far behind the first each follows (s). */
const SHARE = [0.2, 0.22, 0.2, 0.2, 0.34];
const LAG = [0, 0.012, 0.024, 0.045, 0.06];
/** The bend at full strength (rad), and how long until it is gone (s). */
const BEND = 1.35;
const SECONDS = 0.7;
const FIRST = 0.022;

const axis = new Vector3();
const turn = new Quaternion();
const parent = new Quaternion();

export class HitJolt {
  private readonly bones: readonly Object3D[];
  /** World axis the body bends about, times how far. */
  private readonly bend = new Vector3();
  private t = Number.POSITIVE_INFINITY;

  constructor(bones: readonly Object3D[]) {
    this.bones = bones;
  }

  /** A blow travelling along (x, z), of `strength` 0..1; `swing` twists it (−1 left, 1 right). */
  hit(x: number, z: number, strength: number, swing = 0): void {
    const n = Math.hypot(x, z) || 1;
    // Up × direction: the top goes the way the blow goes.
    this.bend.set(z / n, swing * 0.95, -x / n).multiplyScalar(BEND * strength);
    // Already giving way on the frame the blow lands.
    this.t = FIRST;
  }

  get active(): boolean {
    return this.t < SECONDS;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.t += dt;
    const size = this.bend.length();
    if (size < 1e-6) return;
    axis.copy(this.bend).multiplyScalar(1 / size);
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i]!;
      const t = this.t - LAG[i]!;
      if (t <= 0 || !bone.parent) continue;
      bone.parent.getWorldQuaternion(parent);
      turn.setFromAxisAngle(axis, size * SHARE[i]! * springAt(t));
      // Turn about a world axis, written in the parent's frame.
      bone.quaternion.premultiply(parent).premultiply(turn).premultiply(parent.conjugate());
    }
  }
}

/** A struck spring: out fast, back a little past rest, gone. Peaks near 1. */
export function springAt(t: number): number {
  const w = RATE * Math.sqrt(1 - DAMPING * DAMPING);
  return 1.8 * Math.exp(-RATE * DAMPING * t) * Math.sin(w * t);
}
