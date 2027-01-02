import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HOLD_TUNING } from '../src/characters/flashlight-hold';
import type { LoadedRig } from '../src/characters/rig-loader';
import { standOn } from '../src/scenes/look-trial/footing';
import { GRIP } from '../src/scenes/look-trial/player';
import { jumps, LAMP, type Limit, most, STEADY } from './fixtures/pose-steps';
import { clock, type Led, type Picture, steady, steadyRig } from './fixtures/steady-figure';

/*
 * No part of the player jumps from one picture to the next, whenever the thumb lets go (#326).
 * Two blind reviewers found jumps in the films, where every number about the feet was green: those were
 * measured a step at a time.
 */
const RATES = [60, 30, 20, 10];
const GAITS: Record<string, Led> = {
  sneak: { speed: 1.7, mode: 'CROUCH' },
  walk: { speed: 1.8 },
  jog: { speed: 3.6 },
  run: { speed: 6.4, mode: 'SPRINT' },
};
/** A leg's own stride is more than an arm's (17 cm and 30 degrees at a run): setting off, a step that stops. */
const LEGS: Limit = { far: 0.22, turn: 36 };
/** At the toe's last push off into a run its clip turns the foot by this (36 as well, with #440's blends). */
const OFF: Limit = { far: 0.22, turn: 40 };
/** Down into a crouch and up again the hips go 30 cm themselves. */
// (15 cm once the clips go over as #440 has them do it.)
const LOW: Limit = { far: 0.155, turn: 25 };
/** The head of a lamp that is off goes with the hand as it goes down. */
const HANGS: Limit = { far: 0.205, turn: LAMP.turn };
/** An arm at a run goes 11 cm by itself. */
const RUN: Limit = { far: 0.14, turn: 25 };
const isLeg = (part: string) => /Leg|Foot/.test(part);
const limits = (part: string, others = STEADY) =>
  part === 'light'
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

  it.each(
    RATES.flatMap((rate) =>
      Object.keys(GAITS).flatMap((gait) =>
        [true, false].flatMap((lit) =>
          [0, 1, 2, 3, 4, 5].map((sixth) => ({ rate, gait, lit, sixth })),
        ),
      ),
    ).filter(({ rate, lit }) => lit || rate === 30),
  )(
    'sets off and stops without a jump, whenever that is: $gait, lit $lit, $rate pictures a second ($sixth of 6)',
    ({ rate, gait, lit, sixth }) => {
      const dt = 1 / rate;
      const go = { ...GAITS[gait]!, lit };
      const rest = { mode: gait === 'sneak' ? 'CROUCH' : 'IDLE', lit };
      const goes = steady(rig, dt);
      goes.live(1.5, go);
      const own = most(goes.live(2.5, go));
      const limit = (part: string): Limit => {
        const foot = gait === 'run' && part.startsWith('Foot');
        const base = foot ? OFF : limits(part, gait === 'run' ? RUN : STEADY);
        return {
          far: Math.max(base.far, own[part]!.far * 1.25),
          turn: Math.max(base.turn, own[part]!.turn * 1.25),
        };
      };
      const faults: string[] = [];
      // Every picture of a stride, and then some, at thirty a second.
      const all = Math.round((rate === 30 ? 1.1 : 0.55) * 30);
      for (let k = sixth; k < all; k += 6) {
        const it = steady(rig, dt);
        const seen = it.live(1, rest).slice(-1);
        seen.push(...it.live(1.5 + k / 30 + (rate === 30 ? 0 : k * 0.0167), go));
        const stop = seen.length;
        seen.push(...it.live(1.5, rest));
        for (const fault of jumps(seen, limit)) faults.push(`let go ${k}, ${stop}: ${fault}`);
      }
      expect(faults.join('\n')).toBe('');
    },
  );

  it.each(RATES.flatMap((rate) => ['stands', 'crouches'].map((does) => ({ rate, does }))))(
    'goes back to standing without a jump: $does, $rate pictures a second',
    ({ rate, does }) => {
      for (const lit of [true, false]) {
        const it = steady(rig, 1 / rate);
        const rest = { mode: 'IDLE', lit };
        const seen: Picture[] = it.live(1.5, rest).slice(-Math.round(rate / 2));
        if (does === 'crouches') seen.push(...it.live(1.2, { ...rest, mode: 'CROUCH' }));
        seen.push(...it.live(2, rest));
        const faults = jumps(seen, (part) =>
          part === 'light' && !lit && does === 'crouches'
            ? HANGS
            : limits(part, does === 'crouches' ? LOW : STEADY),
        );
        expect(faults.join('\n'), lit ? 'lit' : 'dark').toBe('');
      }
    },
  );
});
