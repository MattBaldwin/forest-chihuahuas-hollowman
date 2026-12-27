import { afterEach, describe, expect, it } from 'vitest';
import { gameLoadMark, onGameLoadMark } from '../src/engine/perf/load-marks';

const marks = () =>
  performance
    .getEntriesByType('mark')
    .map((m) => m.name)
    .filter((n) => n.startsWith('fch:game:'));

describe('gameLoadMark', () => {
  afterEach(() => performance.clearMarks());

  it('marks each phase under the fch:game: prefix, in order', () => {
    gameLoadMark('load-start');
    gameLoadMark('worldgen');
    gameLoadMark('first-frame');
    expect(marks()).toEqual(['fch:game:load-start', 'fch:game:worldgen', 'fch:game:first-frame']);
  });

  it('starts each load afresh, so the marks describe the latest game only', () => {
    gameLoadMark('load-start');
    gameLoadMark('first-frame');
    gameLoadMark('load-start');
    expect(marks()).toEqual(['fch:game:load-start']);
    expect(performance.getEntriesByName('fch:game:first-frame')).toHaveLength(0);
  });

  it('leaves other marks alone', () => {
    performance.mark('something-else');
    gameLoadMark('load-start');
    expect(performance.getEntriesByName('something-else')).toHaveLength(1);
  });

  it('tells listeners of each mark as it is made, until they stop (#353)', () => {
    const heard: string[] = [];
    const stop = onGameLoadMark((phase) => heard.push(phase));
    gameLoadMark('load-start');
    gameLoadMark('worldgen');
    stop();
    gameLoadMark('scenery');
    expect(heard).toEqual(['load-start', 'worldgen']);
  });
});
