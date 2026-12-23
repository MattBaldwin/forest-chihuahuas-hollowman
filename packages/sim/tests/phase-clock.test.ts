import { TICK_MS, type Phase, type SessionLength, type SimEvent } from '@fch/protocol';
import { SessionPresetType, cycleSeconds, sessionPresetFor, sessionSeconds } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { defaultContent } from '../src/content';
import { PhaseClock, nextPhase, type PhasePace } from '../src/phase/clock';
import { createSim } from '../src/sim';
import { phaseClockSystem } from '../src/systems/phase-clock';
import { SYSTEMS } from '../src/systems';

const PACE: PhasePace = { phaseSeconds: { DAY: 10, DUSK: 4, NIGHT: 6, DAWN: 2 }, days: 3 };
const presets = () => defaultContent().all(SessionPresetType);

const ofType = <K extends SimEvent['type']>(events: SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

/** A sim that runs only the clock (cheap enough to tick through a whole session). */
function clockSim(mode: 'MULTIPLAYER' | 'SINGLE_PLAYER' = 'MULTIPLAYER') {
  return createSim({ seed: 'clock', mode, systems: [phaseClockSystem] });
}

describe('PhaseClock', () => {
  it('loops DAY → DUSK → NIGHT → DAWN → DAY', () => {
    expect(nextPhase('DAY')).toBe('DUSK');
    expect(nextPhase('DUSK')).toBe('NIGHT');
    expect(nextPhase('NIGHT')).toBe('DAWN');
    expect(nextPhase('DAWN')).toBe('DAY');
  });

  it('starts on Day 1 at DAY and ends each phase on the first tick at or after its end', () => {
    const clock = new PhaseClock(PACE);
    expect(clock.state).toEqual({
      phase: 'DAY',
      day: 1,
      startedAtMs: 0,
      endsAtMs: 10_000,
      days: 3,
    });
    expect(clock.advance(9_950, 199)).toEqual([]);
    const [changed] = clock.advance(10_000, 200);
    expect(changed).toEqual({
      type: 'PHASE_CHANGED',
      tick: 200,
      from: 'DAY',
      to: 'DUSK',
      day: 1,
      startedAtMs: 10_000,
      endsAtMs: 14_000,
      days: 3,
    });
    expect(clock.state.phase).toBe('DUSK');
  });

  it('counts a new day at dawn’s end, never at night', () => {
    const clock = new PhaseClock(PACE);
    const seen: [Phase, number][] = [];
    for (let t = 0; t <= 22_000; t += TICK_MS) {
      for (const e of clock.advance(t, t / TICK_MS)) seen.push([e.to, e.day]);
    }
    expect(seen).toEqual([
      ['DUSK', 1],
      ['NIGHT', 1],
      ['DAWN', 1],
      ['DAY', 2],
    ]);
  });

  it('runs every phase a long jump passed, in order, without drifting', () => {
    const clock = new PhaseClock(PACE);
    const events = clock.advance(44_030, 1);
    expect(events.map((e) => e.to)).toEqual([
      'DUSK',
      'NIGHT',
      'DAWN',
      'DAY',
      'DUSK',
      'NIGHT',
      'DAWN',
      'DAY',
    ]);
    // Each phase starts where the last ended, not at the tick that noticed.
    expect(clock.state).toMatchObject({ phase: 'DAY', day: 3, startedAtMs: 44_000 });
  });

  it('syncs the whole clock and resets to a new pace', () => {
    const clock = new PhaseClock(PACE);
    clock.advance(12_000, 240);
    expect(clock.sync(240)).toEqual({
      type: 'PHASE_SYNC',
      tick: 240,
      phase: 'DUSK',
      day: 1,
      startedAtMs: 10_000,
      endsAtMs: 14_000,
      days: 3,
    });
    clock.reset({ ...PACE, days: 9 }, 500);
    expect(clock.state).toEqual({
      phase: 'DAY',
      day: 1,
      startedAtMs: 500,
      endsAtMs: 10_500,
      days: 9,
    });
  });
});

describe('session presets', () => {
  it('has Short, Standard and Long for multiplayer, and single player’s own longer preset', () => {
    const standard = sessionPresetFor(presets(), 'MULTIPLAYER', 'STANDARD');
    // Bible → Game structure: Day ~7 m, Dusk ~2 m, Night ~4 m, Dawn ~30 s, about 8 days.
    expect(standard.phaseSeconds).toEqual({ DAY: 420, DUSK: 120, NIGHT: 240, DAWN: 30 });
    expect(standard.days).toBe(8);
    const single = sessionPresetFor(presets(), 'SINGLE_PLAYER', 'SHORT');
    expect(single.id).toBe('session-preset.single-player');
    // The lobby's length does not change single player's pace.
    expect(sessionPresetFor(presets(), 'SINGLE_PLAYER', 'LONG')).toBe(single);
    expect(single.phaseSeconds.DAY).toBeGreaterThan(standard.phaseSeconds.DAY);
  });

  it('lasts about as long as the bible targets, final assault aside', () => {
    const minutes = (length: SessionLength) =>
      sessionSeconds(sessionPresetFor(presets(), 'MULTIPLAYER', length)) / 60;
    // Short ~75 min, Standard ~2 h, Long ~3 h, each before the final assault.
    expect(minutes('SHORT')).toBe(60);
    expect(minutes('STANDARD')).toBe(108);
    expect(minutes('LONG')).toBe(170);
    expect(minutes('SHORT')).toBeLessThan(minutes('STANDARD'));
    expect(minutes('STANDARD')).toBeLessThan(minutes('LONG'));
    const single = sessionPresetFor(presets(), 'SINGLE_PLAYER', 'STANDARD');
    // 25–35 nights over 8–12 hours.
    expect(single.days).toBeGreaterThanOrEqual(25);
    expect(single.days).toBeLessThanOrEqual(35);
    expect(sessionSeconds(single) / 3600).toBeGreaterThanOrEqual(8);
    expect(sessionSeconds(single) / 3600).toBeLessThanOrEqual(12);
  });

  it('every preset’s clock reaches the day after its last at exactly its session duration', () => {
    for (const preset of presets()) {
      const clock = new PhaseClock(preset);
      const end = sessionSeconds(preset) * 1000;
      const changes = clock.advance(end, 0);
      expect(changes).toHaveLength(preset.days * 4);
      expect(clock.state).toMatchObject({ phase: 'DAY', day: preset.days + 1, startedAtMs: end });
      expect(cycleSeconds(preset) * preset.days * 1000).toBe(end);
    }
  });
});

describe('the sim’s day/night phase', () => {
  it('runs first in the tick, before every other system', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    expect(sim.systemNames[0]).toBe('phase-clock');
    expect(SYSTEMS).toContain(phaseClockSystem);
  });

  it('reports the phase in snapshots and emits PHASE_CHANGED, tick by tick (Short)', () => {
    const sim = clockSim();
    sim.setSessionLength('SHORT');
    const preset = sessionPresetFor(presets(), 'MULTIPLAYER', 'SHORT');
    expect(sim.snapshot().phase).toBe('DAY');
    const changes: Extract<SimEvent, { type: 'PHASE_CHANGED' }>[] = [];
    const endTick = (sessionSeconds(preset) * 1000) / TICK_MS;
    for (let t = 0; t < endTick; t++) {
      sim.tickOnce();
      changes.push(...ofType(sim.events.drain(), 'PHASE_CHANGED'));
      if (t === 300 / (TICK_MS / 1000) - 1) expect(sim.snapshot().phase).toBe('DUSK');
    }
    expect(changes).toHaveLength(preset.days * 4);
    expect(changes.at(-1)).toMatchObject({ to: 'DAY', day: preset.days + 1 });
    expect(sim.timeMs).toBe(sessionSeconds(preset) * 1000);
    // The first dusk began exactly when the Short day ended.
    expect(changes[0]).toMatchObject({
      tick: 300 / (TICK_MS / 1000),
      from: 'DAY',
      to: 'DUSK',
      day: 1,
      startedAtMs: 300_000,
      endsAtMs: 390_000,
      days: 6,
    });
    expect(sim.phaseClock).toMatchObject({ phase: 'DAY', day: 7 });
  });

  it('uses single player’s own preset whatever the session length', () => {
    const sim = clockSim('SINGLE_PLAYER');
    sim.setSessionLength('SHORT');
    expect(sim.phaseClock.endsAtMs).toBe(600_000);
    expect(sim.phaseClock.days).toBe(30);
  });

  it('defaults to Standard and takes the session length as an option', () => {
    expect(clockSim().phaseClock.endsAtMs).toBe(420_000);
    const long = createSim({ seed: 's', mode: 'MULTIPLAYER', sessionLength: 'LONG', systems: [] });
    expect(long.phaseClock).toMatchObject({ endsAtMs: 540_000, days: 10 });
  });

  it('only changes the session length before the first tick', () => {
    const sim = clockSim();
    sim.setSessionLength('LONG');
    expect(sim.phaseClock.days).toBe(10);
    sim.tickOnce();
    expect(() => sim.setSessionLength('SHORT')).toThrow(/already running/);
    expect(sim.phaseClock.days).toBe(10);
  });

  it('can start Day 1 at another phase, at the session pace, before the first tick (#215)', () => {
    const sim = clockSim('SINGLE_PLAYER');
    const preset = sessionPresetFor(presets(), 'SINGLE_PLAYER', 'STANDARD');
    sim.setStartPhase('NIGHT');
    expect(sim.phase).toBe('NIGHT');
    expect(sim.phaseClock).toMatchObject({
      phase: 'NIGHT',
      day: 1,
      startedAtMs: 0,
      endsAtMs: preset.phaseSeconds.NIGHT * 1000,
      days: preset.days,
    });
    expect(sim.phaseSync()).toMatchObject({ type: 'PHASE_SYNC', phase: 'NIGHT', day: 1 });
    // The loop runs on from there: Night 1 ends in Dawn, then Day 2.
    const changes: Extract<SimEvent, { type: 'PHASE_CHANGED' }>[] = [];
    const ticks = ((preset.phaseSeconds.NIGHT + preset.phaseSeconds.DAWN) * 1000) / TICK_MS;
    for (let t = 0; t < ticks; t++) {
      sim.tickOnce();
      changes.push(...ofType(sim.events.drain(), 'PHASE_CHANGED'));
    }
    expect(changes.map((c) => [c.to, c.day])).toEqual([
      ['DAWN', 1],
      ['DAY', 2],
    ]);
    expect(() => sim.setStartPhase('DUSK')).toThrow(/already running/);
    expect(() => clockSim().setStartPhase('NOON' as Phase)).toThrow(RangeError);
  });

  it('starts at the chosen phase at the session length already picked', () => {
    const sim = clockSim();
    sim.setSessionLength('LONG');
    sim.setStartPhase('DUSK');
    const long = sessionPresetFor(presets(), 'MULTIPLAYER', 'LONG');
    expect(sim.phaseClock).toMatchObject({
      phase: 'DUSK',
      endsAtMs: long.phaseSeconds.DUSK * 1000,
      days: long.days,
    });
  });

  it('gives adapters a PHASE_SYNC without emitting it', () => {
    const sim = clockSim();
    for (let t = 0; t < 10; t++) sim.tickOnce();
    sim.events.drain();
    expect(sim.phaseSync()).toEqual({
      type: 'PHASE_SYNC',
      tick: 10,
      phase: 'DAY',
      day: 1,
      startedAtMs: 0,
      endsAtMs: 420_000,
      days: 8,
    });
    expect(sim.events.drain()).toEqual([]);
  });

  it('is the same for every seed (the clock reads no randomness)', () => {
    const a = createSim({ seed: 'a', mode: 'MULTIPLAYER', systems: [phaseClockSystem] });
    const b = createSim({ seed: 'b', mode: 'MULTIPLAYER', systems: [phaseClockSystem] });
    for (let t = 0; t < 8_500; t++) {
      a.tickOnce();
      b.tickOnce();
    }
    expect(a.phaseClock).toEqual(b.phaseClock);
    expect(a.phase).toBe('DUSK');
  });
});
