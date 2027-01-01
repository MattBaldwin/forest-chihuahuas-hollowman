import { readFileSync } from 'node:fs';
import { EnemyType, loadGameContent } from '@fch/content';
import { afterEach, describe, expect, it } from 'vitest';
import { ARROW_FADE, EdgeArrows, type Side } from '../src/camera/edge-arrows';
import { FoesBehind, RUNS_AT } from '../src/camera/foes-behind';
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
  fought?: number,
) {
  for (let i = 0; i < Math.round(seconds * rate); i++) {
    foes.begin(1 / rate);
    for (const { id, x = 0, z, speed = 0, strikes = false, inSight } of all) {
      const off = Math.hypot(x, z);
      if (inSight) foes.inSight(id);
      else foes.out(id, x, z, (-x / off) * speed, (-z / off) * speed, strikes);
    }
    if (fought !== undefined) foes.fights(fought);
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
    foes.begin(1 / rate);
    foes.out(3, 0, 6, 5, 0, false);
    foes.end();
    expect(foes.told).toEqual([null, null]);
  });

  it('one never seen who strikes from behind', () => {
    const foes = new FoesBehind();
    expect(run(foes, rate, 1 / rate, [{ id: 2, z: 1.5, strikes: true }])).toEqual([2]);
  });

  it('the nearest two of more, or the one they fight and the nearest', () => {
    const four: Foe[] = [9, 4, 7, 5].map((z, i) => ({ id: i + 2, z, speed: 4 }));
    expect(run(new FoesBehind(), rate, 0.5, four)).toEqual([3, 5]);
    expect(run(new FoesBehind(), rate, 0.5, four, 9)).toEqual([3, 9]);
    // Near as well, and told of anyway: still one arrow each.
    expect(run(new FoesBehind(), rate, 0.5, four.slice(0, 3), 2)).toEqual([2, 3]);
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
  const at = (boxes: ReturnType<typeof box>[], was = Number.NaN, taken = Number.NaN) =>
    clearAtEdge(20, was, H, [boxes], taken);
  it('about the player’s shoulders, and above what is there', () => {
    expect(at([])).toBe(422);
    const y = at([box(380, 440), box(310, 330)]);
    expect(y + 10).toBeLessThan(380);
    expect(y - 10).toBeGreaterThan(330);
    // What is at the other side is none of its business.
    expect(clearAtEdge(370, Number.NaN, H, [[box(200, 500)]], Number.NaN)).toBe(422);
  });
  it('above the other arrow on its side', () => {
    expect(at([], Number.NaN, 422)).toBeLessThan(422 - 20);
  });
  it('where it was, as long as that is clear', () => {
    expect(at([], 350)).toBe(350);
    expect(at([box(300, 320)], 350)).toBe(350);
    expect(at([box(340, 360)], 350)).toBe(422);
  });
  it('nowhere rather than over something', () => {
    expect(at([box(100, 700)])).toBeNaN();
  });
});

describe.each(RATES)('an arrow stays where it is, at %i pictures a second', (rate) => {
  const DEG = Math.PI / 180;
  /** The heights of a phone held upright, nothing in the way but the other arrow. */
  const setUp = () => {
    const arrows = new EdgeArrows(2);
    const height = (place: number, side: Side, at: number) => {
      const other = arrows.kept(1 - place);
      return clearAtEdge(20, at, 844, [], other?.side === side ? other.y : Number.NaN);
    };
    let now = 0;
    /** What each place drew in every picture of `seconds`. `asides`: at s since then (degrees). */
    return (seconds: number, asides: readonly ((t: number) => number)[], ids = [7, 8]) => {
      const drawn: (string | null)[][] = asides.map(() => []);
      for (let i = 0; i < Math.round(seconds * rate); i++) {
        now += 1000 / rate;
        asides.forEach((aside, place) => {
          const p = arrows.step(place, ids[place]!, aside(i / rate) * DEG, Math.round(now), height);
          drawn[place]!.push(p && `${p.side}:${p.y}`);
        });
      }
      return drawn;
    };
  };
  const places = (drawn: readonly (string | null)[]) => [
    ...new Set(drawn.filter((p) => p !== null)),
  ];
  /** Never from one place to another without having faded between. */
  const neverJumps = (drawn: readonly (string | null)[]) => {
    let was: string | null = null;
    let gone = 0;
    for (const p of drawn) {
      if (p === null) gone++;
      else {
        if (was !== null && p !== was)
          expect(gone / rate).toBeGreaterThan(ARROW_FADE / 1000 - 0.05);
        gone = 0;
        was = p;
      }
    }
  };

  it('with one crossing behind, left, right and left again: one change at the most', () => {
    for (const [peak, seconds] of [
      [15, 1],
      [30, 1],
      [60, 1.2],
      [60, 2],
    ] as const) {
      const run = setUp();
      // From 160 degrees to the left of the look, round behind, and back.
      const [drawn] = run(seconds, [
        (t) => {
          const past = -20 + (peak + 20) * Math.sin((Math.PI * t) / seconds);
          return past < 0 ? -180 - past : 180 - past;
        },
      ]);
      expect(places(drawn!).length, `${peak} degrees in ${seconds} s`).toBeLessThanOrEqual(2);
      neverJumps(drawn!);
    }
  });

  it('changes sides once, faded, for one who goes over and stays', () => {
    const run = setUp();
    const [drawn] = run(3, [(t) => (t < 1 ? -150 : 150)]);
    expect(places(drawn!)).toEqual(['-1:422', '1:422']);
    neverJumps(drawn!);
    expect(drawn!.at(-1)).toBe('1:422');
    // Not while only just past straight behind.
    expect(places(setUp()(3, [(t) => (t < 1 ? -150 : 165)])[0]!)).toEqual(['-1:422']);
  });

  it('with two of them passing each other: neither takes the other’s place', () => {
    const run = setUp();
    const [a, b] = run(3, [(t) => (t < 1 ? -150 : 150), (t) => (t < 1.1 ? 150 : -150)]);
    neverJumps(a!);
    neverJumps(b!);
    expect(places(a!)).toHaveLength(2);
    expect(places(b!)).toHaveLength(2);
    a!.forEach((p, i) => p !== null && expect(p).not.toBe(b![i]));
  });

  it('with two on one side: one above the other, whoever is nearer', () => {
    const [a, b] = setUp()(1, [() => -150, (t) => -140 - 20 * t]);
    expect(places(a!)).toEqual(['-1:422']);
    expect(places(b!)).toHaveLength(1);
    expect(b![0]).not.toBe(a![0]);
  });

  it('fades before it points to somebody else elsewhere', () => {
    const run = setUp();
    const [first] = run(1, [() => -150]);
    const [then] = run(1, [() => 150], [9]);
    expect(first![0]).toBe('-1:422');
    neverJumps([...first!, ...then!]);
    expect(then!.at(-1)).toBe('1:422');
  });
});

it('fades for as long as the style sheet says', () => {
  const css = readFileSync(
    new URL('../src/ui/screens/GameHud.module.css', import.meta.url),
    'utf8',
  );
  expect(Number(/\.foeArrow \{[^}]*opacity (\d+)ms/.exec(css)?.[1])).toBe(ARROW_FADE);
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
