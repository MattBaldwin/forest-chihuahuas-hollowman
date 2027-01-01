import { EnemyType, loadGameContent } from '@fch/content';
import { afterEach, describe, expect, it } from 'vitest';
import { FoesBehind, MOST_TOLD, RUNS_AT } from '../src/camera/foes-behind';
import { clearAtEdge, foeArrow, onFoeArrow, setFoeArrow } from '../src/state/foe-mark';

/** #484: an arrow at the edge for one out of the picture the player knows of, or who comes for them. */
interface Foe {
  id: number;
  /** From the player (m). */
  x?: number;
  z: number;
  /** Coming straight at the player (m/s). */
  speed?: number;
  strikes?: boolean;
  inSight?: boolean;
}
const RATES = [20, 30, 60];

/** `seconds` of these at `rate` pictures a second. */
function run(
  foes: FoesBehind,
  rate: number,
  seconds: number,
  all: readonly Foe[],
  room = MOST_TOLD,
) {
  for (let i = 0; i < Math.round(seconds * rate); i++) {
    foes.begin(1 / rate, room);
    for (const { id, x = 0, z, speed = 0, strikes = false, inSight } of all) {
      const off = Math.hypot(x, z);
      if (inSight) foes.inSight(id);
      else foes.out(id, x, z, (-x / off) * speed, (-z / off) * speed, strikes);
    }
    foes.end();
  }
  return foes.told.filter((id) => id !== null).sort();
}

describe.each(RATES)('who out of the picture gets an arrow, at %i pictures a second', (rate) => {
  it('one they had in the picture, in the first picture without them, and for 10 s', () => {
    const foes = new FoesBehind();
    expect(run(foes, rate, 1, [{ id: 2, z: 6, inSight: true }])).toEqual([]);
    expect(run(foes, rate, 1 / rate, [{ id: 2, z: 6 }])).toEqual([2]);
    expect(run(foes, rate, 9.7, [{ id: 2, z: 6 }])).toEqual([2]);
    expect(run(foes, rate, 0.5, [{ id: 2, z: 6 }])).toEqual([]);
  });

  it('not one they never saw, who stands or stalks, however near', () => {
    const foes = new FoesBehind();
    expect(run(foes, rate, 3, [{ id: 2, z: 6 }])).toEqual([]);
    expect(run(foes, rate, 3, [{ id: 2, z: 2, speed: 1.8 }])).toEqual([]);
  });

  it('one never seen who runs at them, at once, and no longer once it only stands', () => {
    const foes = new FoesBehind();
    expect(run(foes, rate, 1 / rate, [{ id: 2, x: 3, z: 7, speed: 4.4 }])).toEqual([2]);
    expect(run(foes, rate, 0.9, [{ id: 2, z: 5 }])).toEqual([2]);
    expect(run(foes, rate, 0.3, [{ id: 2, z: 5 }])).toEqual([]);
  });

  it('not one who runs past or away', () => {
    const foes = new FoesBehind();
    expect(run(foes, rate, 1, [{ id: 2, z: 6, speed: -5 }])).toEqual([]);
    foes.begin(1 / rate, MOST_TOLD);
    foes.out(3, 0, 6, 5, 0, false);
    foes.end();
    expect(foes.told).toEqual([null, null]);
  });

  it('one never seen who strikes from behind', () => {
    const foes = new FoesBehind();
    expect(run(foes, rate, 1 / rate, [{ id: 2, z: 1.5, strikes: true }])).toEqual([2]);
  });

  it('the nearest two of more, or one beside the mark of the one they fight', () => {
    const four: Foe[] = [9, 4, 7, 5].map((z, i) => ({ id: i + 2, z, speed: 4 }));
    expect(run(new FoesBehind(), rate, 0.5, four)).toEqual([3, 5]);
    expect(run(new FoesBehind(), rate, 0.5, four, 1)).toEqual([3]);
  });

  it('nobody beyond 10 m, known or running', () => {
    const foes = new FoesBehind();
    run(foes, rate, 0.5, [{ id: 2, z: 11, inSight: true }]);
    expect(run(foes, rate, 1, [{ id: 2, z: 10.1, speed: 5 }])).toEqual([]);
    expect(run(foes, rate, 1, [{ id: 2, z: 9.9 }])).toEqual([2]);
    // A step back and forth over the line does not make it flicker.
    expect(run(foes, rate, 1, [{ id: 2, z: 10.3 }])).toEqual([2]);
    expect(run(foes, rate, 1 / rate, [{ id: 2, z: 10.6 }])).toEqual([]);
  });
});

it('keeps each in its place, and does not change over for a hand’s width', () => {
  const foes = new FoesBehind();
  const at = (a: number, b: number, c: number): Foe[] => [
    { id: 2, z: a, speed: 4 },
    { id: 3, z: b, speed: 4 },
    { id: 4, z: c, speed: 4 },
  ];
  run(foes, 30, 0.1, at(5, 6, 8));
  const first = [...foes.told];
  run(foes, 30, 0.1, at(6, 5, 5.8));
  expect(foes.told).toEqual(first);
  run(foes, 30, 0.1, at(6, 5, 5.2));
  expect([...foes.told].sort()).toEqual([3, 4]);
  expect(foes.told.indexOf(3)).toBe(first.indexOf(3));
});

it('tells every enemy’s walk from its run', () => {
  const all = loadGameContent().all(EnemyType);
  expect(all.length).toBeGreaterThan(4);
  for (const e of all) {
    expect(e.walkSpeed, e.id).toBeLessThan(RUNS_AT);
    expect(e.runSpeed, e.id).toBeGreaterThan(RUNS_AT);
  }
});

describe('where an arrow stands', () => {
  const H = 844;
  const box = (top: number, bottom: number) => ({ left: 0, right: 120, top, bottom });
  it('at its own height when that is clear', () => {
    expect(clearAtEdge(20, 300, H, [[]], [])).toBe(300);
    expect(clearAtEdge(370, 300, H, [[box(200, 420)]], [])).toBe(300);
  });
  it('beside a card, a button or a label, never on one', () => {
    const y = clearAtEdge(20, 300, H, [[box(290, 330)], [box(240, 280)], []], [])!;
    expect(y - 10).toBeGreaterThan(330);
  });
  it('clear of another arrow on that side only', () => {
    expect(
      Math.abs(clearAtEdge(20, 300, H, [], [{ x: 20, y: 300, edge: -1 }])! - 300),
    ).toBeGreaterThan(20);
    expect(clearAtEdge(20, 300, H, [], [{ x: 370, y: 300, edge: 1 }])).toBe(300);
  });
  it('nowhere rather than over something', () => {
    expect(clearAtEdge(20, 300, H, [[box(100, 700)]], [])).toBeNull();
  });
});

describe('the arrows’ places', () => {
  afterEach(() => [0, 1].forEach((place) => setFoeArrow(place, null)));
  it('tell the HUD only what changed', () => {
    const told: [number, boolean][] = [];
    const off = onFoeArrow((place, p) => told.push([place, p !== null]));
    setFoeArrow(0, { x: 20, y: 300, edge: -1 });
    setFoeArrow(0, { x: 20, y: 300.3, edge: -1 });
    setFoeArrow(1, { x: 370, y: 300, edge: 1 });
    setFoeArrow(0, null);
    off();
    setFoeArrow(1, null);
    expect(told).toEqual([
      [0, false],
      [1, false],
      [0, true],
      [1, true],
      [0, false],
    ]);
    expect(foeArrow(1)).toBeNull();
  });
});
