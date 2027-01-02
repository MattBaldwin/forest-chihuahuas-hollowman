import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HOLD_TUNING } from '../src/characters/flashlight-hold';
import type { LoadedRig } from '../src/characters/rig-loader';
import { standOn } from '../src/scenes/look-trial/footing';
import { GRIP } from '../src/scenes/look-trial/player';
import { jumps, LAMP, type Limit, most, STEADY, TIP } from './fixtures/pose-steps';
import { clock, type Led, type Picture, steady, steadyRig } from './fixtures/steady-figure';

/*
 * No part of the player jumps from one picture to the next, whenever the thumb lets go, and the stick
 * stays out of both legs (#326). Two blind reviewers found both in the films, where every number about
 * the feet was green: those were measured a step at a time.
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
/** Down into a crouch and up again the hips go 30 cm themselves. */
const LOW: Limit = { far: 0.15, turn: 25 };
/** An arm at a run goes 11 cm by itself. */
const RUN: Limit = { far: 0.14, turn: 25 };
/** The stick may touch the cloth (m). */
const CLOTH = 0.006;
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
        const base = limits(part, gait === 'run' ? RUN : STEADY);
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
        const deep = Math.min(...seen.slice(stop).map((p) => p.clear));
        if (deep < -CLOTH)
          faults.push(`let go ${k}: the stick is ${(-deep * 100).toFixed(1)} cm in a leg, after`);
      }
      expect(faults.join('\n')).toBe('');
    },
  );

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
          'is hit and turned left',
          'is turned',
          'is hit and turned right',
          'staggers',
          'staggers, turned right',
          'guards',
          'crouches',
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
        // (Turned by the blow, the arm with the light goes out round the chest, and has to come back.)
        const turned = / left/.test(does) ? -1 : / right/.test(does) ? 1 : 0;
        if (does === 'is turned') it.view.struck(0, 1, 0.5, 1);
        if (/^(is hit|staggers)/.test(does)) it.view.struck(0, 1, 1, turned);
        if (/^staggers/.test(does)) {
          it.view.stumble();
          it.live(0.4, { ...rest, action: 'STAGGER' });
        }
        if (does === 'guards') it.live(0.8, { ...rest, action: 'BLOCK' });
        if (does === 'crouches') seen.push(...it.live(1.2, { ...rest, mode: 'CROUCH' }));
        else if (does !== 'stands') {
          // (What the blow itself does, until its follow-through is over.)
          expect(Math.min(...seen.map((p) => p.clear)), 'before').toBeGreaterThan(0);
          seen.length = 0;
          for (let i = 0; i < rate && (i < rate * 0.3 || it.view.swinging); i++)
            it.live(1 / rate, rest);
        }
        seen.push(...it.live(2, rest));
        const faults = jumps(seen, (part) => limits(part, does === 'crouches' ? LOW : STEADY));
        expect(faults.join('\n'), lit ? 'lit' : 'dark').toBe('');
        expect(Math.min(...seen.map((p) => p.clear)), 'the stick in a leg').toBeGreaterThan(0);
      }
    },
  );

  // (As the blow itself throws it: its chest turns 23 degrees in a thirtieth of a second, its head 32.)
  const ANY: Limit = { far: Infinity, turn: Infinity };
  const STRUCK: Record<string, Limit> = {
    Torso: { far: 0.04, turn: 25 },
    Head: { far: 0.14, turn: 34 },
    UpperArmL: { far: 0.13, turn: 31 },
    LowerArmL: { far: 0.14, turn: 34 },
    HandL: { far: 0.15, turn: 10 },
    light: { far: 0.155, turn: 10 },
  };
  const HITS = [-1, -0.5, 0, 0.5, 1].map((twist) => ({
    twist,
    all: [0.5, 1].flatMap((hard) =>
      [false, true].flatMap((staggers) =>
        [
          { x: 0, z: 1 },
          { x: 0.7, z: 0.7 },
          { x: -0.7, z: 0.7 },
        ].map((from) => ({ hard, staggers, from })),
      ),
    ),
  }));
  it.each(
    RATES.flatMap((rate) =>
      [60, 0].flatMap((stop) => HITS.map((hits) => ({ rate, stop, ...hits }))),
    ),
  )(
    'takes the arm with the light along as a blow turns it, no faster than an arm: turned $twist, $rate pictures a second, stopped for $stop ms',
    ({ rate, stop, twist, all }) => {
      const faults: string[] = [];
      for (const { hard, staggers, from } of all) {
        const it = steady(rig, 1 / rate, { x: 0, z: -1.2 });
        const rest = { mode: 'IDLE', lit: true };
        const seen: Picture[] = it.live(1.5, rest).slice(-3);
        it.view.struck(from.x, from.z, hard, twist);
        if (staggers) it.view.stumble();
        if (stop) it.view.hitStop(stop);
        seen.push(...it.live(0.4, staggers ? { ...rest, action: 'STAGGER' } : rest));
        const name = `${hard} hard, turned ${twist}, ${staggers ? 'staggers' : 'stands'}, along ${from.x}`;
        for (const fault of jumps(seen, (part) => STRUCK[part] ?? ANY))
          faults.push(`${name}: ${fault}`);
        // Never out straight to the side, where the sleeve hides the hand from behind.
        for (const [part, under] of [
          ['LowerArmL', 0.15],
          ['HandL', 0.25],
        ] as const) {
          const least = Math.min(...seen.map((p) => p.from.UpperArmL.y - p.from[part].y));
          if (least < under)
            faults.push(`${name}: ${part} ${(least * 100).toFixed(0)} cm under the shoulder`);
        }
      }
      expect(faults.join('\n')).toBe('');
    },
  );
});
