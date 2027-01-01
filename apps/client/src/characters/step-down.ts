import type { LocomotionInput } from './locomotion';

/** A drop of 0.6 m takes a quarter of a second; the simulation says a tick late that it is over. */
const DROPS_FOR = 0.3;
/** Going up faster than this (m/s) is a jump, not a step. */
const JUMPS = 1;

/**
 * Who steps off a log or a crate is in the air for the simulation, for a moment (#483). Drawn so,
 * they threw an arm up as in a jump. They go on as they went instead, and come down with the body;
 * only a jump, or a longer drop, shows them in the air.
 */
export class StepDown {
  private onGround: LocomotionInput['mode'] | null = null;
  private since = 0;

  /** What to draw for `input`, `dt` seconds after the last. */
  drawn(input: LocomotionInput, dt: number): LocomotionInput {
    if (input.mode !== 'AIRBORNE') {
      this.onGround = input.mode;
      this.since = 0;
      return input;
    }
    this.since += dt;
    if (input.vy > JUMPS || this.since > DROPS_FOR) this.onGround = null;
    return this.onGround === null ? input : { ...input, mode: this.onGround };
  }
}
