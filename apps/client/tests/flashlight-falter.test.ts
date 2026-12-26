import { LightType, loadGameContent } from '@fch/content';
import { SERVER_TICK_HZ, TICK_SECONDS, type LightState, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import {
  FALTER,
  FlashlightFalter,
  dimmedLevel,
  falterLevel,
  falterSchedule,
} from '../src/engine/lighting/flashlight-falter';

/** A beam running low dims and falters until it dies (#380), never flashing too fast. */

/** The flashlight's last stretch, s (content). */
const LINE = loadGameContent().require(LightType, 'light.flashlight').low!.secondsLeft;
/** Samples a second: faster than any frame rate the game draws at. */
const HZ = 120;
const SEEDS = 200;

type Sample = { t: number; level: number; steady: number };

/**
 * Falls of a drawn brightness: each time it drops below three quarters of its steady (unfaltered)
 * brightness from above. A dip is one; so is the light going out (drawn 0).
 */
function falls(samples: readonly Sample[]): number[] {
  const out: number[] = [];
  let below = false;
  for (const { t, level, steady } of samples) {
    const now = level < 0.75 * steady;
    if (now && !below) out.push(t);
    below = now;
  }
  return out;
}

/** The most falls in any one second (a sliding window). */
function worstSecond(times: readonly number[]): number {
  let worst = 0;
  let j = 0;
  for (let i = 0; i < times.length; i++) {
    while (times[i]! - times[j]! >= 1) j++;
    worst = Math.max(worst, i - j + 1);
  }
  return worst;
}

/** A light's whole last stretch drawn from its schedule, then 1 s out. */
function stretch(seed: number, reducedMotion = false): Sample[] {
  const schedule = falterSchedule(seed, LINE);
  const out: Sample[] = [];
  for (let i = 0; i <= (LINE + 1) * HZ; i++) {
    const s = i / HZ;
    const steady = dimmedLevel(Math.min(1, s / LINE));
    out.push({ t: s, steady, level: s < LINE ? falterLevel(s, LINE, schedule, reducedMotion) : 0 });
  }
  return out;
}

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe('the falter’s look (#380)', () => {
  it('dims from full to a floor where its pool of light is still plain, holding up early', () => {
    expect(dimmedLevel(0)).toBe(1);
    expect(dimmedLevel(1)).toBeCloseTo(FALTER.floor, 9);
    expect(FALTER.floor).toBeGreaterThanOrEqual(0.5);
    expect(dimmedLevel(0.25)).toBeGreaterThan(0.9);
    for (let p = 0; p < 1; p += 0.05) expect(dimmedLevel(p + 0.05)).toBeLessThan(dimmedLevel(p));
  });

  it('stutters twice as it turns low, then falters at uneven gaps that close towards the end', () => {
    const f = falterSchedule(7, LINE);
    expect(f.slice(0, 2).map((x) => x.start)).toEqual([...FALTER.stutter]);
    const gaps = f.slice(1).map((x, i) => x.start - f[i]!.start);
    const early = gaps.filter((_, i) => f[i + 1]!.start < LINE / 2);
    const late = gaps.filter((_, i) => f[i + 1]!.start > LINE - 10);
    expect(Math.min(...early.slice(1))).toBeGreaterThan(3);
    expect(Math.max(...late)).toBeLessThan(1.2);
    expect(new Set(late.map((g) => g.toFixed(3))).size).toBeGreaterThan(late.length / 2);
  });

  it('feels worse towards the end by longer, deeper dips, not by a faster rate', () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const f = falterSchedule(seed, LINE);
      const last = f.filter((x) => x.start >= (2 * LINE) / 3);
      const first = f.slice(2, 5); // after the stutter, which is short and deep to be seen
      expect(mean(last.map((x) => x.length))).toBeGreaterThan(mean(first.map((x) => x.length)));
      expect(mean(last.map((x) => x.depth))).toBeLessThan(mean(first.map((x) => x.depth)));
      for (const x of f) {
        expect(x.length).toBeGreaterThanOrEqual(0.04);
        expect(x.length).toBeLessThanOrEqual(0.3);
        expect(x.length).toBeLessThan(FALTER.minGap);
        expect(x.depth).toBeLessThan(0.75); // every dip is a fall the limit counts
      }
    }
  });

  it(`never falls more than ${FALTER.maxFallsPerSecond} times in any second, the switch-off included (${SEEDS} seeds, ${HZ} samples/s)`, () => {
    let worst = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const f = falls(stretch(seed));
      worst = Math.max(worst, worstSecond(f));
      // It does falter, and most near the end.
      expect(f.filter((t) => t > LINE - 10).length).toBeGreaterThan(8);
    }
    expect(worst).toBeLessThanOrEqual(FALTER.maxFallsPerSecond);
  });

  it('with reduced motion only dims, steadily: the only fall is going out', () => {
    for (let seed = 1; seed <= 20; seed++) expect(falls(stretch(seed, true))).toEqual([LINE]);
  });

  it('repeats exactly, and each light falters in its own time', () => {
    expect(falterSchedule(3, LINE)).toEqual(falterSchedule(3, LINE));
    expect(falterSchedule(3, LINE)).not.toEqual(falterSchedule(4, LINE));
  });
});

describe('FlashlightFalter (#380)', () => {
  const lit = (low: boolean, on = true): LightState => ({
    sourceId: 'light.flashlight',
    on,
    radius: 18,
    intensity: 1,
    cone: 0.66,
    ...(low && on ? { low: true as const } : {}),
  });
  const lineOf = (id: string) => (id === 'light.flashlight' ? LINE : undefined);
  const DRAIN = 0.09;
  const own = (
    entityId: number,
    t: number,
    secondsLeft: number,
    reason: 'LOW' | 'TOGGLED' | 'SYNC' | 'EMPTY',
    on = true,
  ): SimEvent => ({
    type: 'LIGHT_CHANGED',
    tick: Math.round(t * SERVER_TICK_HZ),
    audience: 'me',
    entityId,
    sourceId: 'light.flashlight',
    reason,
    on,
    charge: secondsLeft * DRAIN,
    chargeMax: 100,
    drainPerSecond: DRAIN,
  });

  /**
   * One player's light through its last stretch as this client draws it, sampled at `HZ`, from
   * sim time 100 s (as it turns low): they press its switch at `toggles` (seconds in), and can
   * rejoin at `rejoinAt` (a new client, told by `SYNC`). Its fuel drains only while it is on.
   */
  function play(id: number, toggles: readonly number[], rejoinAt?: number): Sample[] {
    const start = 100;
    let f = new FlashlightFalter(lineOf);
    f.hear([own(id, start, LINE, 'LOW')]);
    let on = true;
    let left = LINE;
    let dark = 0;
    let steady = 1;
    const out: Sample[] = [];
    const presses = [...toggles];
    let rejoined = rejoinAt === undefined;
    for (let i = 0; dark < 1; i++) {
      const t = start + i / HZ;
      if (!rejoined && t - start >= rejoinAt!) {
        rejoined = true;
        f = new FlashlightFalter(lineOf);
        f.hear([own(id, t, left, 'SYNC', on)]);
      }
      // Out of presses with it off: they switch it back on, to see it out.
      if (left > 0 && !on && presses.length === 0) presses.push(t - start);
      if (left > 0 && presses.length && t - start >= presses[0]!) {
        presses.shift();
        on = !on;
        f.hear([own(id, t, left, 'TOGGLED', on)]);
      }
      if (on) {
        left -= 1 / HZ;
        if (left <= 0) {
          f.hear([own(id, t, 0, 'EMPTY', false)]);
          on = false;
        }
      }
      if (left <= 0) dark += 1 / HZ; // out: a second of dark after
      const drawn = on ? f.level(id, lit(true), t, t, false) : 0;
      if (on) steady = dimmedLevel((LINE - left) / LINE);
      out.push({ t, level: drawn, steady });
    }
    return out;
  }

  it(`never falls more than ${FALTER.maxFallsPerSecond} times in any second when switched off and on, or rejoined part-way (${SEEDS} lights)`, () => {
    let worst = 0;
    for (let id = 1; id <= SEEDS; id++) {
      // Presses at uneven gaps of 1–4 s through the stretch (deterministic per light).
      const toggles: number[] = [];
      for (let t = 2 + (id % 7); t < LINE + 30;) {
        toggles.push(t);
        t += 1 + ((id * 37 + toggles.length * 11) % 30) / 10;
      }
      worst = Math.max(worst, worstSecond(falls(play(id, toggles))));
      worst = Math.max(worst, worstSecond(falls(play(id, [], 5 + (id % 50)))));
    }
    expect(worst).toBeLessThanOrEqual(FALTER.maxFallsPerSecond);
  });

  it('the stutter comes once: not again when switched back on, nor after a rejoin', () => {
    const fallsIn = (xs: readonly Sample[], from: number) =>
      falls(xs.filter((x) => x.t - 100 >= from && x.t - 100 < from + 1)).length;
    // Switched off at 10 s and back on at 12 s: quiet for a second after.
    expect(fallsIn(play(9, [10, 12]), 12)).toBe(0);
    // Rejoined at 30 s: told by SYNC it is 30 s in, so only what its schedule has then.
    const schedule = falterSchedule(9, LINE);
    const due = schedule.filter((x) => x.start >= 30 && x.start < 31).length;
    expect(fallsIn(play(9, [], 30), 30)).toBe(due);
  });

  it('times the local light from its fuel, whenever it is first seen', () => {
    const f = new FlashlightFalter(lineOf);
    // Told at sim time 10 s that it has 15 s left: three quarters through its last minute.
    f.hear([own(5, 10, 15, 'SYNC')]);
    f.level(5, lit(true), 10, 10, true);
    expect(f.view(5)!.s).toBeCloseTo(LINE - 15, 6);
    expect(f.level(5, lit(true), 16, 16, true)).toBeCloseTo(dimmedLevel((LINE - 9) / LINE), 6);
  });

  it('dims other players’ lights from when they are first seen low, and never falters them', () => {
    const f = new FlashlightFalter(lineOf);
    expect(f.level(2, lit(false), 100, 100, false)).toBe(1);
    const xs: Sample[] = [];
    for (let i = 0; i <= LINE * HZ; i++) {
      const t = 100 + i / HZ;
      xs.push({ t, level: f.level(2, lit(true), t, t, false), steady: dimmedLevel(i / HZ / LINE) });
    }
    expect(falls(xs)).toEqual([]);
    expect(xs.at(-1)!.level).toBeCloseTo(FALTER.floor, 6);
    // Switched off and on it keeps its place; refilled (lit, not low) it starts afresh.
    f.level(2, lit(true, false), 200, 200, false);
    expect(f.level(2, lit(true), 201, 201, false)).toBeCloseTo(FALTER.floor, 6);
    f.level(2, lit(false), 202, 202, false);
    expect(f.level(2, lit(true), 203, 203, false)).toBe(1);
  });

  it('keeps pace with the battery on slow frames, and its clock never runs back', () => {
    const f = new FlashlightFalter(lineOf);
    f.hear([own(7, 100, LINE, 'LOW')]);
    // Frames crawl (1 s of frame time) while 30 s of sim time pass: half way, as the battery is.
    f.level(7, lit(true), 50, 100, true);
    expect(f.level(7, lit(true), 51, 130, true)).toBeCloseTo(dimmedLevel(0.5), 6);
    // A snapshot that reads earlier (a resync back) does not move it back.
    f.level(7, lit(true), 51.5, 120, true);
    expect(f.view(7)!.s).toBeGreaterThanOrEqual(30);
  });

  it('a pinned clock (debug captures only) can show an earlier moment', () => {
    const f = new FlashlightFalter(lineOf);
    f.hear([own(7, 100, LINE, 'LOW')]);
    f.level(7, lit(true), 140, 140, true);
    f.pinClock(100.05);
    expect(f.level(7, lit(true), 100.05, 100.05, true)).toBeCloseTo(1, 4);
    expect(f.view(7)!.s).toBeCloseTo(0.05, 4);
  });

  it('is full for a light that is not low, off, or of a kind with no low line', () => {
    const f = new FlashlightFalter(lineOf);
    expect(f.level(1, lit(false), 5, 5, false)).toBe(1);
    expect(f.level(1, lit(true, false), 5, 5, false)).toBe(1);
    expect(f.level(1, { ...lit(true), sourceId: 'light.torch' }, 5, 5, false)).toBe(1);
    expect(f.level(1, undefined, 5, 5, false)).toBe(1);
    expect(TICK_SECONDS).toBe(1 / SERVER_TICK_HZ);
  });
});
