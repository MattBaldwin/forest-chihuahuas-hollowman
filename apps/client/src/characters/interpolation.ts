/**
 * Render-side interpolation between sim states. The renderer draws entities
 * slightly in the past, between the two buffered states that bracket the render
 * time, so motion is smooth at any frame rate whatever the 20 Hz tick does.
 */
import type { TransformState } from '@fch/protocol';
import { lerp } from '@fch/shared';

export interface TimedState<T> {
  /** Sim time in ms. */
  time: number;
  value: T;
}

export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function lerpTransform(a: TransformState, b: TransformState, t: number): TransformState {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z, b.z, t),
    yaw: lerpAngle(a.yaw, b.yaw, t),
  };
}

/** A short time-ordered buffer of states for one entity. */
export class InterpolationBuffer<T> {
  private readonly states: TimedState<T>[] = [];
  private readonly capacity: number;
  private readonly mix: (a: T, b: T, t: number) => T;

  constructor(mix: (a: T, b: T, t: number) => T, capacity = 32) {
    this.mix = mix;
    this.capacity = capacity;
  }

  /** Add a state. Out-of-order or duplicate times are ignored. */
  push(time: number, value: T): void {
    const last = this.states[this.states.length - 1];
    if (last && time <= last.time) return;
    this.states.push({ time, value });
    if (this.states.length > this.capacity) this.states.shift();
  }

  get size(): number {
    return this.states.length;
  }

  get latest(): TimedState<T> | undefined {
    return this.states[this.states.length - 1];
  }

  /**
   * The state at `time`. Before the first state it holds the first; after the
   * last it holds the last (no extrapolation, so late packets never overshoot).
   */
  sample(time: number): T | undefined {
    const n = this.states.length;
    if (n === 0) return undefined;
    const first = this.states[0]!;
    if (time <= first.time) return first.value;
    for (let i = n - 1; i > 0; i--) {
      const a = this.states[i - 1]!;
      const b = this.states[i]!;
      if (time >= a.time) {
        if (time >= b.time) return b.value;
        return this.mix(a.value, b.value, (time - a.time) / (b.time - a.time));
      }
    }
    return this.states[n - 1]!.value;
  }
}
