import { describe, expect, it } from 'vitest';
import type { AiView, Brain } from '../src/ai/brain';
import { huntOutOfTheLight } from '../src/ai/hunt';
import type { Candidate } from '../src/ai/perception';

/**
 * Who the night hunts (#482, `hunt.ts`), on stubs: players out of the light only, shared out
 * between them, and back to camp once nobody is out.
 */

const CAMP = { x: 0, z: 0 };
/** The fire's keep-out, metres: out of the light is past it. */
const LIGHT = 9;

function hunter(eid: number, x: number): Brain {
  return {
    eid,
    summoned: true,
    campHome: { ...CAMP },
    home: { ...CAMP },
    leaving: false,
    follow: null,
    hunting: null,
    rushOn: null,
    target: null,
    state: 'PATROL',
    awareness: new Map(),
    seenAt: 0,
    lastKnown: null,
    lastKnownAt: 0,
    returning: false,
    at: { x, z: 0 },
    def: {
      fearsFire: true,
      light: { kind: 'STUNNED_BY' },
      ai: { rushOutOfLight: 25, temperament: 'HUNTER' },
    },
  } as unknown as Brain;
}

function world(players: number[]) {
  const view = {
    tick: 100,
    ticks: (s: number) => Math.round(s * 20),
    looks: (eid: number) => (players.includes(eid) ? 0 : null),
    position: (eid: number) => (brains.find((b) => b.eid === eid) as unknown as { at: never })?.at,
    keepOut: () => ({ ...CAMP, r: LIGHT }),
  } as unknown as AiView;
  const brains: Brain[] = [];
  const chased: [number, number][] = [];
  const patrols: number[] = [];
  const hunt = (fighters: Candidate[]) =>
    huntOutOfTheLight(
      brains,
      view,
      fighters,
      () => true,
      1,
      (b, t) => {
        chased.push([b.eid, t]);
        b.target = t;
        b.state = 'CHASE';
      },
      (b) => patrols.push(b.eid),
    );
  return { brains, chased, patrols, hunt };
}

const at = (eid: number, x: number, z = 0): Candidate => ({ eid, x, y: 0, z, height: 1 });

describe('who the night hunts (#482)', () => {
  it('a dog out in the dark while its owner sits in the light is no quarry', () => {
    const w = world([1]);
    w.brains.push(hunter(10, 80));
    // The owner (1) by the fire, the dog (2) 40 m out.
    w.hunt([at(1, 2), at(2, 40)]);
    expect(w.chased).toEqual([]);
    expect(w.brains[0]!.hunting).toBeNull();
  });

  it('two players out: the wave is shared out, then goes to the nearer', () => {
    const w = world([1, 2]);
    for (const [eid, x] of [
      [10, 80],
      [11, 85],
      [12, 90],
    ] as const)
      w.brains.push(hunter(eid, x));
    // One 40 m out east, one 40 m out west: the east one is nearer all three.
    w.hunt([at(1, 40), at(2, -40)]);
    const on = new Map(w.chased.map(([b, t]) => [b, t]));
    expect(on.get(10)).toBe(1);
    expect(on.get(11)).toBe(2);
    expect(on.get(12)).toBe(1);
  });

  it('nobody out of the light any more: back to the camp', () => {
    const w = world([1]);
    const b = hunter(10, 80);
    w.brains.push(b);
    w.hunt([at(1, 40)]);
    expect(b.hunting).toBe(1);
    b.state = 'PATROL';
    b.target = null;
    w.hunt([at(1, 2)]);
    expect(b.hunting).toBeNull();
    expect(b.home).toEqual(CAMP);
    expect(w.patrols).toEqual([10]);
  });

  it('within its reach it is left to the staged rush: the hunt does not set it off', () => {
    const w = world([1]);
    w.brains.push(hunter(10, 30));
    w.hunt([at(1, 15)]);
    expect(w.chased).toEqual([]);
    expect(w.brains[0]!.hunting).toBe(1);
  });
});
