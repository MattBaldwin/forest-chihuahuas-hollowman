import { type Phase, TICK_MS } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { type PhaseSky, type PhaseState, SkyFollow } from '../src/engine/look/sky-follow';

/**
 * The sky's phase ease as the atmosphere runs it (`atmosphere.ts`: setPhase, catchUp, 8 s), with
 * what a frame shows: the phase it eases from until halfway, then the one it eases to.
 */
class Sky implements PhaseSky {
  from: Phase = 'DAY';
  to: Phase = 'DAY';
  t = 1;
  setPhase(phase: Phase, immediate = false): void {
    if (immediate) {
      this.from = this.to = phase;
      this.t = 1;
      return;
    }
    if (phase === this.to) return;
    this.from = this.t >= 0.5 ? this.to : this.from;
    this.to = phase;
    this.t = 0;
  }
  catchUp(seconds: number): void {
    if (!(seconds > 0)) return;
    this.t = Math.max(this.t, Math.min(1, seconds / 8));
  }
  step(dt: number): void {
    this.t = Math.min(1, this.t + dt / 8);
  }
  get shown(): Phase {
    return this.t >= 0.5 ? this.to : this.from;
  }
}

const NOTHING_YET: PhaseState = { phase: 'DAY', tick: 0, phaseClock: null };
const at = (phase: Phase, tick: number, startedTick: number): PhaseState => ({
  phase,
  tick,
  phaseClock: { phase, startedAtMs: startedTick * TICK_MS },
});

describe('the sky and the first phase from the authority (#29)', () => {
  it('a game that starts at night shows night from its first snapshot, never day first', () => {
    const sky = new Sky();
    const follow = new SkyFollow(sky);
    // The scenery is built before the first snapshot: the store still holds its default.
    follow.start(NOTHING_YET);
    follow.frame(NOTHING_YET);
    sky.step(1 / 30);
    // The first snapshot: night began a moment ago (a game started at night).
    follow.frame(at('NIGHT', 3, 1));
    expect(sky.shown).toBe('NIGHT');
    expect(sky.t).toBe(1);
  });

  it('a game that resumes at night shows night at once too', () => {
    const sky = new Sky();
    const follow = new SkyFollow(sky);
    follow.start(NOTHING_YET);
    follow.frame(at('NIGHT', 9000, 8990));
    expect(sky.shown).toBe('NIGHT');
  });

  it('when the snapshot came first, loading takes its phase, and a later change still eases', () => {
    const sky = new Sky();
    const follow = new SkyFollow(sky);
    follow.start(at('DAY', 40, 1));
    expect(sky.shown).toBe('DAY');
    follow.frame(at('DUSK', 41, 41));
    // Nightfall eases across (8 s), as it always has.
    expect(sky.t).toBe(0);
    expect(sky.shown).toBe('DAY');
    for (let i = 0; i < 8 * 30; i++) {
      sky.step(1 / 30);
      follow.frame(at('DUSK', 42 + i, 41));
    }
    expect(sky.shown).toBe('DUSK');
  });

  it('a review capture’s held phase is shown as it is', () => {
    const sky = new Sky();
    const follow = new SkyFollow(sky);
    follow.start(at('DAY', 40, 1));
    follow.frame(at('DAY', 41, 1), 'NIGHT');
    expect(sky.shown).toBe('NIGHT');
  });
});
