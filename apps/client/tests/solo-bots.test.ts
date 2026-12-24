import { describe, expect, it } from 'vitest';
import { MAX_PLAYERS } from '@fch/protocol';
import { ALL_BOTS, soloBots } from '../src/net/solo-bots';

describe('single player bots (#261)', () => {
  it('fills every other player slot when asked for all', () => {
    expect(ALL_BOTS).toBe(MAX_PLAYERS - 1);
  });

  it('adds none by default, in any build', () => {
    expect(soloBots('', true)).toBe(0);
    expect(soloBots('', false)).toBe(0);
    expect(soloBots('?kit=1&spawn=water.ford&phase=night', true)).toBe(0);
  });

  it('adds the asked-for count where the test switches are honoured', () => {
    expect(soloBots('?bots=2', true)).toBe(2);
    expect(soloBots('?bots=0', true)).toBe(0);
    expect(soloBots(`?bots=${ALL_BOTS}`, true)).toBe(ALL_BOTS);
  });

  it('ignores the request in a build without the test switches', () => {
    expect(soloBots('?bots=2', false)).toBe(0);
    expect(soloBots(`?bots=${ALL_BOTS}`, false)).toBe(0);
  });

  it('caps the count at the free player slots and ignores anything but a whole number', () => {
    expect(soloBots('?bots=50', true)).toBe(ALL_BOTS);
    for (const bad of ['-1', '2.5', 'x', '', '1e2', ' 3']) {
      expect(soloBots(`?bots=${encodeURIComponent(bad)}`, true)).toBe(0);
    }
  });

  it('keeps the benchmark at its fixed load in every build, so its numbers stay comparable', () => {
    for (const bench of ['1', 'path', 'true', 'views']) {
      expect(soloBots(`?bench=${bench}&quality=medium`, false)).toBe(ALL_BOTS);
      expect(soloBots(`?bench=${bench}`, true)).toBe(ALL_BOTS);
    }
    // Not a benchmark: no bots.
    expect(soloBots('?bench=0', false)).toBe(0);
  });
});
