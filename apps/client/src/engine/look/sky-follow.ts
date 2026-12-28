import { type Phase, TICK_MS } from '@fch/protocol';

/** What of the sky a follower drives (the atmosphere's phase ease). */
export interface PhaseSky {
  setPhase(phase: Phase, immediate?: boolean): void;
  catchUp(secondsIntoPhase: number): void;
}

/** The store's day/night state a frame reads. */
export interface PhaseState {
  readonly phase: Phase;
  readonly tick: number;
  readonly phaseClock: { readonly phase: Phase; readonly startedAtMs: number } | null;
}

/**
 * The sky follows the authoritative day/night phase (#29). A change eases across; the first phase
 * the authority sends is where the game already is, so the sky goes there at once. Until then the
 * store holds its default ('DAY', tick 0): a game that starts or resumes at night, whose first
 * snapshot came after the scenery was built, once showed daylight easing into night.
 */
export class SkyFollow {
  private readonly sky: PhaseSky;
  /** Whether the authority has sent a snapshot (its phase) yet. */
  private heard = false;

  constructor(sky: PhaseSky) {
    this.sky = sky;
  }

  /** At loading: the sky as the store has it now, without easing. */
  start(state: PhaseState): void {
    this.heard = state.tick > 0;
    this.sky.setPhase(state.phase, true);
  }

  /** Each frame. `held`: a review capture's phase (debug builds), shown as it is. */
  frame(state: PhaseState, held?: Phase): void {
    const phase = held ?? state.phase;
    const first = !this.heard && state.tick > 0;
    if (state.tick > 0) this.heard = true;
    this.sky.setPhase(phase, held !== undefined || first || !this.heard);
    if (held === undefined && state.phaseClock?.phase === phase) {
      this.sky.catchUp((state.tick * TICK_MS - state.phaseClock.startedAtMs) / 1000);
    }
  }
}
