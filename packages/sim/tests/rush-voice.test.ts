import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import { AGAIN_SECONDS, ANSWER_SECONDS, createRushVoices, VOICES } from '../src/ai/rush-voice';

/** Who screams as they rush (#482): the rules alone, on a stub. */
const TPS = 20;

function voices() {
  const heard: { eid: number; tick: number; answer: boolean }[] = [];
  const down = new Set<number>();
  /** Those that have come up to him and wait their turn (no longer running at him). */
  const waiting = new Set<number>();
  let now = 0;
  const v = createRushVoices({
    rng: createRng('voices'),
    ticks: (s) => Math.round(s * TPS),
    able: (eid) => !down.has(eid),
    position: () => ({ x: 0, z: 0 }),
    running: (eid) => !waiting.has(eid),
    scream: (eid, _at, answer) => heard.push({ eid, tick: now, answer }),
  });
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * TPS; i++) v.tick(++now);
  };
  const start = (eid: number, lead = false) => v.started(eid, 1, now, lead);
  return { heard, down, waiting, run, start };
}

describe('the Hollowed scream as they rush (#482)', () => {
  it('one screams at once, and not again for a while however often it takes up the chase', () => {
    const { heard, run, start } = voices();
    start(10);
    expect(heard).toEqual([{ eid: 10, tick: 0, answer: false }]);
    run(3);
    start(10);
    run(AGAIN_SECONDS - 4);
    start(10);
    expect(heard.length).toBe(1);
    run(2);
    start(10);
    expect(heard.length).toBe(2);
  });

  it('a pack: the first at once, the rest answer a moment later, never more than three at once', () => {
    const { heard, run, start } = voices();
    for (const eid of [10, 11, 12, 13, 14]) start(eid);
    run(2);
    expect(heard[0]).toEqual({ eid: 10, tick: 0, answer: false });
    const answers = heard.slice(1);
    expect(answers.length).toBe(VOICES - 1);
    for (const a of answers) {
      expect(a.answer).toBe(true);
      expect(a.tick / TPS).toBeGreaterThanOrEqual(ANSWER_SECONDS[0] - 1e-9);
      expect(a.tick / TPS).toBeLessThanOrEqual(ANSWER_SECONDS[1] + 1e-9);
    }
  });

  it('an answer not yet given is dropped if it no longer runs at him when it is due: it came up and waits', () => {
    const { heard, waiting, run, start } = voices();
    start(10);
    start(11);
    start(12);
    waiting.add(11);
    run(2);
    expect(heard.map((h) => h.eid)).toEqual([10, 12]);
  });

  it('an answer not yet given is dropped if it goes down or is staggered first', () => {
    const { heard, down, run, start } = voices();
    start(10);
    start(11);
    down.add(11);
    run(2);
    expect(heard.map((h) => h.eid)).toEqual([10]);
  });

  it('the lead of a step-out screams as it sets off: inside its own 8 s, and with three sounding', () => {
    const { heard, run, start } = voices();
    start(10);
    run(3);
    start(10, true);
    expect(heard.map((h) => [h.eid, h.tick, h.answer])).toEqual([
      [10, 0, false],
      [10, 3 * TPS, false],
    ]);
    for (const eid of [11, 12, 13]) start(eid);
    run(1);
    start(14, true);
    expect(heard.at(-1)).toEqual({ eid: 14, tick: 4 * TPS, answer: false });
  });

  it('one that rushes alone, later, leads again', () => {
    const { heard, run, start } = voices();
    start(10);
    run(5);
    start(11);
    expect(heard.map((h) => [h.eid, h.answer])).toEqual([
      [10, false],
      [11, false],
    ]);
  });
});
