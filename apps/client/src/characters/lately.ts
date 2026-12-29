/**
 * Where two points of a body were a picture ago (#372): 1/30 s, at any frame rate. A shorter burst of
 * speed is nothing the eye sees. Allocates nothing per frame.
 */
import { Vector3 } from 'three';

const PICTURE = 1 / 30;
/** So many frames are remembered; of each: how long ago (s), and the two points. */
const FRAMES = 12;
const STRIDE = 7;

const p = new Vector3();

export class Lately {
  private readonly past = new Float64Array(FRAMES * STRIDE);
  private last = 0;
  private known = 0;

  get empty(): boolean {
    return this.known === 0;
  }

  forget(): void {
    this.known = 0;
  }

  /** Time goes on by `dt` (s). */
  age(dt: number): void {
    for (let i = 0; i < this.known; i++) this.past[i * STRIDE]! += dt;
  }

  /** They are at `a` and `b` now. */
  put(a: Vector3, b: Vector3): void {
    this.last = this.known > 0 ? (this.last + 1) % FRAMES : 0;
    this.known = Math.min(FRAMES, this.known + 1);
    const k = this.last * STRIDE;
    this.past[k] = 0;
    a.toArray(this.past as unknown as number[], k + 1);
    b.toArray(this.past as unknown as number[], k + 4);
  }

  /** The first of them on the frame before. */
  before(a: Vector3): Vector3 {
    return a.fromArray(this.past as unknown as number[], this.last * STRIDE + 1);
  }

  /** Where they were a picture ago (or on the frame before, if that is longer); returns how long ago (s). */
  recall(a: Vector3, b: Vector3): number {
    const past = this.past as unknown as number[];
    let k = this.last;
    let newer = k;
    for (let i = 1; i < this.known && past[k * STRIDE]! < PICTURE - 1e-6; i++) {
      newer = k;
      k = (k + FRAMES - 1) % FRAMES;
    }
    const at = k * STRIDE;
    a.fromArray(past, at + 1);
    b.fromArray(past, at + 4);
    const old = past[at]!;
    if (newer === k || old <= PICTURE) return Math.max(old, 1e-4);
    const next = newer * STRIDE;
    const share = (old - PICTURE) / (old - past[next]!);
    a.lerp(p.fromArray(past, next + 1), share);
    b.lerp(p.fromArray(past, next + 4), share);
    return PICTURE;
  }
}
