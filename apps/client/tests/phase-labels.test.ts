import { describe, expect, it } from 'vitest';
import { phaseClockOf, type PhaseClockView } from '../src/state/game-store';
import { formatCountdown, phaseLabel } from '../src/ui/screens/phase-labels';

const night: PhaseClockView = {
  phase: 'NIGHT',
  day: 3,
  startedAtMs: 1_000_000,
  endsAtMs: 1_240_000,
  days: 8,
};

describe('HUD day/night line', () => {
  it('formats a countdown as m:ss, rounding up', () => {
    expect(formatCountdown(161_000)).toBe('2:41');
    expect(formatCountdown(160_001)).toBe('2:41');
    expect(formatCountdown(59_000)).toBe('0:59');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-500)).toBe('0:00');
  });

  it('shows the phase, its day, and the time until the next phase (art direction → HUD)', () => {
    // 161 s before the night ends, at 20 Hz.
    const tick = (1_240_000 - 161_000) / 50;
    expect(phaseLabel('NIGHT', night, tick)).toEqual({
      title: 'Night 3',
      detail: '2:41 until dawn',
    });
    const day = { ...night, phase: 'DAY' as const, endsAtMs: 60_000 };
    expect(phaseLabel('DAY', day, 0)).toEqual({ title: 'Day 3', detail: '1:00 until dusk' });
  });

  it('shows the snapshot’s phase alone until the clock agrees with it', () => {
    expect(phaseLabel('DAWN', night, 0)).toEqual({ title: 'Dawn', detail: null });
    expect(phaseLabel('DAY', null, 0)).toEqual({ title: 'Day', detail: null });
  });

  it('reads the clock from PHASE_SYNC and PHASE_CHANGED only', () => {
    expect(
      phaseClockOf({
        type: 'PHASE_SYNC',
        tick: 1,
        phase: 'NIGHT',
        day: 3,
        startedAtMs: 1_000_000,
        endsAtMs: 1_240_000,
        days: 8,
      }),
    ).toEqual(night);
    expect(
      phaseClockOf({
        type: 'PHASE_CHANGED',
        tick: 1,
        from: 'DUSK',
        to: 'NIGHT',
        day: 3,
        startedAtMs: 1_000_000,
        endsAtMs: 1_240_000,
        days: 8,
      }),
    ).toEqual(night);
    expect(phaseClockOf({ type: 'DODGE_STARTED', tick: 1, entityId: 1 })).toBeNull();
  });
});
