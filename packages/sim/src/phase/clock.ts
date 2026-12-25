import { PHASES, type Phase, type SimEvent } from '@fch/protocol';

/** The pace a clock runs at: seconds per phase and the planned days (a `session-preset`). */
export interface PhasePace {
  readonly phaseSeconds: Readonly<Record<Phase, number>>;
  readonly days: number;
}

/** Where the day/night loop is. Times are sim time in ms (`tick × TICK_MS`). */
export interface PhaseClockState {
  readonly phase: Phase;
  /** 1-based day number; Night N belongs to day N, and the next Dawn ends it. */
  readonly day: number;
  readonly startedAtMs: number;
  readonly endsAtMs: number;
  /** Planned days before the final assault (from the pace). */
  readonly days: number;
}

export type PhaseChangedEvent = Extract<SimEvent, { type: 'PHASE_CHANGED' }>;
export type PhaseSyncEvent = Extract<SimEvent, { type: 'PHASE_SYNC' }>;

/** The phase after `phase` in the loop `DAY → DUSK → NIGHT → DAWN → DAY`. */
export function nextPhase(phase: Phase): Phase {
  return PHASES[(PHASES.indexOf(phase) + 1) % PHASES.length] as Phase;
}

/** A phase's length in whole ms (presets are in seconds). */
export function phaseMs(pace: PhasePace, phase: Phase): number {
  return Math.round(pace.phaseSeconds[phase] * 1000);
}

/**
 * The day/night state machine (#29). Deterministic: it reads only the sim time it is given.
 * Each phase starts exactly where the last one ended (not at the tick that noticed), so phase
 * lengths never drift with the tick rate. A phase ends on the first tick at or after its end
 * time; a long jump runs every phase it passed, in order.
 */
export class PhaseClock {
  private pace: PhasePace;
  private value: PhaseClockState;

  constructor(pace: PhasePace, nowMs = 0) {
    this.pace = pace;
    this.value = PhaseClock.start(pace, nowMs, 'DAY');
  }

  private static start(pace: PhasePace, nowMs: number, phase: Phase, day = 1): PhaseClockState {
    return {
      phase,
      day,
      startedAtMs: nowMs,
      endsAtMs: nowMs + phaseMs(pace, phase),
      days: pace.days,
    };
  }

  get state(): PhaseClockState {
    return this.value;
  }

  /**
   * Start over on Day 1 under a new pace (the game's session length was chosen). The day starts
   * at `DAY` unless `phase` says otherwise (a test launch that starts at night, #215), and on
   * day 1 unless `day` says otherwise (a test start or a loaded save, #306).
   */
  reset(pace: PhasePace, nowMs = 0, phase: Phase = 'DAY', day = 1): void {
    if (!(Number.isSafeInteger(day) && day >= 1)) throw new RangeError(`reset: bad day ${day}`);
    this.pace = pace;
    this.value = PhaseClock.start(pace, nowMs, phase, day);
  }

  /** The pace the clock runs at. */
  get currentPace(): PhasePace {
    return this.pace;
  }

  /** Advance to sim time `nowMs`. Returns one `PHASE_CHANGED` per phase that began, in order. */
  advance(nowMs: number, tick: number): PhaseChangedEvent[] {
    const out: PhaseChangedEvent[] = [];
    while (nowMs >= this.value.endsAtMs) {
      const from = this.value.phase;
      const to = nextPhase(from);
      const startedAtMs = this.value.endsAtMs;
      const day = to === 'DAY' ? this.value.day + 1 : this.value.day;
      this.value = {
        phase: to,
        day,
        startedAtMs,
        endsAtMs: startedAtMs + phaseMs(this.pace, to),
        days: this.pace.days,
      };
      out.push({
        type: 'PHASE_CHANGED',
        tick,
        from,
        to,
        day,
        startedAtMs,
        endsAtMs: this.value.endsAtMs,
        days: this.pace.days,
      });
    }
    return out;
  }

  /**
   * Run the clock on to the start of the next `phase` now (a team wipe runs on to dawn, #42):
   * each phase on the way ends at `nowMs`, so its `PHASE_CHANGED` fires in order. Nothing
   * happens if it is already `phase`.
   */
  skipTo(phase: Phase, nowMs: number, tick: number): PhaseChangedEvent[] {
    const out: PhaseChangedEvent[] = [];
    while (this.value.phase !== phase) {
      this.value = { ...this.value, endsAtMs: Math.min(this.value.endsAtMs, nowMs) };
      out.push(...this.advance(nowMs, tick));
    }
    return out;
  }

  /** The whole clock as a `PHASE_SYNC` event (for a client that just arrived). */
  sync(tick: number): PhaseSyncEvent {
    const { phase, day, startedAtMs, endsAtMs, days } = this.value;
    return { type: 'PHASE_SYNC', tick, phase, day, startedAtMs, endsAtMs, days };
  }
}
