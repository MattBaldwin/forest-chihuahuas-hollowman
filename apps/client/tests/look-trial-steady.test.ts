import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HOLD_TUNING } from '../src/characters/flashlight-hold';
import type { LoadedRig } from '../src/characters/rig-loader';
import { standOn } from '../src/scenes/look-trial/footing';
import { GRIP } from '../src/scenes/look-trial/player';
import { jumps, LAMP, type Limit, STEADY, TIP } from './fixtures/pose-steps';
import { clock, type Picture, steady, steadyRig } from './fixtures/steady-figure';

/*
 * No part of the player jumps from one picture to the next, whenever the thumb lets go, and the stick
 * stays out of both legs (#326). Two blind reviewers found both in the films, where every number about
 * the feet was green: those were measured a step at a time.
 */
const RATES = [60, 30, 20, 10];
/** A leg's own stride is more than an arm's (17 cm and 30 degrees at a run): setting off, a step that stops. */
const LEGS: Limit = { far: 0.22, turn: 36 };
const isLeg = (part: string) => /Leg|Foot/.test(part);
const limits = (part: string, others = STEADY) =>
  part === 'stick'
    ? TIP
    : part === 'light'
      ? { far: others.far + LAMP.far - STEADY.far, turn: LAMP.turn }
      : isLeg(part)
        ? LEGS
        : others;

let rig: LoadedRig;

describe('the player from picture to picture (#326)', () => {
  const tuning = { ...HOLD_TUNING };
  beforeAll(async () => {
    Object.assign(HOLD_TUNING, GRIP);
    vi.spyOn(performance, 'now').mockImplementation(clock);
    standOn(() => 0);
    rig = await steadyRig();
  });
  afterAll(() => {
    Object.assign(HOLD_TUNING, tuning);
    standOn(null);
    vi.restoreAllMocks();
  });

  const ROUND = {
    nobody: null,
    'an enemy ahead': { x: 0, z: -1.2 },
    'one beside': { x: 1.1, z: -0.4 },
  };
  it.each(
    RATES.flatMap((rate) =>
      Object.keys(ROUND).flatMap((near) =>
        [
          'stands',
          'blow',
          'second blow',
          'third blow',
          'misses',
          'is hit',
          'is turned',
          'staggers',
          'guards',
        ].map((does) => ({ rate, near, does })),
      ),
    ).filter(({ rate, near }) => rate === 30 || near === 'an enemy ahead'),
  )(
    'goes back to standing without a jump, the stick out of both legs: $does, $near, $rate pictures a second',
    ({ rate, near, does }) => {
      for (const lit of [true, false]) {
        const it = steady(rig, 1 / rate, ROUND[near as keyof typeof ROUND]);
        const rest = { mode: 'IDLE', lit };
        const seen: Picture[] = it.live(1.5, rest).slice(-Math.round(rate / 2));
        const n = ['blow', 'second blow', 'third blow', 'misses'].indexOf(does);
        if (n >= 0) it.strike('moveset.club', n === 3 ? null : 1.2, rest, n % 3);
        if (does === 'is hit' || does === 'staggers') it.view.struck(0, 1, n ? 1 : 0.5);
        if (does === 'is turned') it.view.struck(0, 1, 0.5, 1);
        if (does === 'staggers') {
          it.view.stumble();
          it.live(0.4, { ...rest, action: 'STAGGER' });
        }
        if (does === 'guards') it.live(0.8, { ...rest, action: 'BLOCK' });
        if (does !== 'stands') {
          // (What the blow itself does, until its follow-through is over.)
          expect(Math.min(...seen.map((p) => p.clear)), 'before').toBeGreaterThan(0);
          seen.length = 0;
          for (let i = 0; i < rate && (i < rate * 0.3 || it.view.swinging); i++)
            it.live(1 / rate, rest);
        }
        seen.push(...it.live(2, rest));
        const faults = jumps(seen, (part) => limits(part));
        expect(faults.join('\n'), lit ? 'lit' : 'dark').toBe('');
        expect(Math.min(...seen.map((p) => p.clear)), 'the stick in a leg').toBeGreaterThan(0);
      }
    },
  );
});
