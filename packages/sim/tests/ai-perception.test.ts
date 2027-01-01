import { EnemyType, loadGameContent, type EnemyDef } from '@fch/content';
import { describe, expect, it } from 'vitest';
import type { Brain } from '../src/ai/brain';
import { NoiseField } from '../src/ai/noise';
import { perceive, SEEN_HEIGHT, type Candidate, type Senses } from '../src/ai/perception';

/** An enemy def with the content defaults and the given changes. */
function def(over: Record<string, unknown> = {}): EnemyDef {
  const registry = loadGameContent().register([
    EnemyType.define({
      id: 'enemy.probe',
      name: 'Probe',
      model: 'models/probe',
      healthMax: 10,
      xpTier: 1,
      ...over,
    } as Parameters<typeof EnemyType.define>[0]),
  ]);
  return registry.get(EnemyType, 'enemy.probe')!;
}

function brain(d: EnemyDef): Brain {
  return {
    returning: false,
    called: false,
    pathFails: 0,
    failedGoal: null,
    fleeTry: 0,
    fleeAgainAt: 0,
    fleeCheckAt: 0,
    fleeCheckAway: 0,
    pathRetryAt: -1,
    eid: 1,
    def: d,
    home: { x: 0, z: 0 },
    state: 'IDLE',
    enteredAt: 0,
    until: 0,
    target: null,
    lastKnown: null,
    lastKnownAt: -1,
    seenAt: Number.NEGATIVE_INFINITY,
    awareness: new Map(),
    heardUpTo: 0,
    goal: null,
    pace: 'STOP',
    path: [],
    pathGoal: null,
    pathAt: -1,
    pathQueued: false,
    blocked: false,
    stuckAt: { x: 0, z: 0 },
    stuckSince: 0,
    stuckTimes: 0,
    face: null,
    buttons: 0,
    attackReadyAt: 0,
    attacking: false,
    stunReadyAt: 0,
    lit: 0,
    watched: false,
    fleeFrom: null,
    provokedBy: null,
    provokedUntil: -1,
    carrying: null,
    robbedAt: null,
    raid: null,
    raidReadyAt: 0,
    sneakLineAt: 0,
    wasWatched: false,
    turn: null,
    turnUntil: -1,
    turnAt: -1,
    answers: false,
    waryUntil: 0,
    leaving: false,
    heldAt: -Infinity,
    lunged: 0,
    lungeOf: -1,
    targetWas: null,
    healthWas: 0,
    shriekReadyAt: 0,
    swarmSlot: null,
    swarmUntil: 0,
    summoned: false,
    besieging: false,
    siegeFrom: null,
    siegeSince: 0,
    siegeLook: 0,
    turnedAt: 0,
    prowlAgain: 0,
    prowlAt: 0,
    placeAgain: 0,
    prowlDir: 1,
    perch: null,
    flyTo: null,
    flySpeed: 0,
    diveReadyAt: 0,
    diveUntil: 0,
    struck: false,
    leader: null,
    follow: null,
    look: 0,
    glanced: new Map(),
    tauntedBy: null,
    joined: new Set(),
    struckBy: new Set(),
    tauntSince: new Map(),
    nearOwnerSince: new Map(),
  };
}

/** Facing -Z (yaw 0), at the origin. */
const ME = { x: 0, y: 0, z: 0, yaw: 0 };
const at = (eid: number, x: number, z: number): Candidate => ({ eid, x, y: 0, z, height: 1.8 });

function senses(o: Partial<Senses> & { candidates: Candidate[] }): Senses {
  return {
    tick: 10,
    interval: 0.2,
    noises: new NoiseField(5),
    noiseAwareness: 0.6,
    levelAt: () => 1,
    clear: () => true,
    sameSide: () => false,
    ...o,
  };
}

describe('enemy perception (#44)', () => {
  it('sees what is in front and in range, not what is behind or beyond', () => {
    const b = brain(def());
    perceive(b, ME, senses({ candidates: [at(2, 0, -10), at(3, 0, 10), at(4, 0, -40)] }));
    expect(b.awareness.get(2)).toBeGreaterThan(0);
    expect(b.awareness.has(3)).toBe(false); // behind
    expect(b.awareness.has(4)).toBe(false); // past 25 m
    expect(b.lastKnown).toEqual({ x: 0, z: -10 });
    expect(b.seenAt).toBe(10);
  });

  it('senses anyone within its near radius, in any direction', () => {
    const b = brain(def());
    perceive(b, ME, senses({ candidates: [at(2, 0, 1.5)], clear: () => false }));
    expect(b.awareness.get(2)).toBeGreaterThan(0);
  });

  it('does not see through what blocks the line of sight', () => {
    const b = brain(def());
    let asked: number[] = [];
    perceive(
      b,
      ME,
      senses({
        candidates: [at(2, 0, -10)],
        clear: (ax, ay, az, bx, by, bz) => {
          asked = [ax, ay, az, bx, by, bz];
          return false;
        },
      }),
    );
    expect(b.awareness.has(2)).toBe(false);
    // From its eyes (0.9 of 1.8 m) to the target's shoulders (0.75 of 1.8 m, #333).
    expect(asked).toEqual([0, 1.62, 0, 0, 1.8 * SEEN_HEIGHT, -10]);
    expect(SEEN_HEIGHT).toBe(0.75);
  });

  it('sees a lit target from further than one in the dark', () => {
    // 15 m: inside the full 25 m, outside the dark 25 × 0.35 = 8.75 m.
    const lit = brain(def());
    perceive(lit, ME, senses({ candidates: [at(2, 0, -15)], levelAt: () => 1 }));
    const dark = brain(def());
    perceive(dark, ME, senses({ candidates: [at(2, 0, -15)], levelAt: () => 0 }));
    expect(lit.awareness.get(2)).toBeGreaterThan(0);
    expect(dark.awareness.has(2)).toBe(false);
    const near = brain(def());
    perceive(near, ME, senses({ candidates: [at(2, 0, -8)], levelAt: () => 0 }));
    expect(near.awareness.get(2)).toBeGreaterThan(0);
  });

  it('grows aware faster up close, and forgets what it no longer notices', () => {
    const near = brain(def());
    const far = brain(def());
    perceive(near, ME, senses({ candidates: [at(2, 0, -4)] }));
    perceive(far, ME, senses({ candidates: [at(2, 0, -20)] }));
    expect(near.awareness.get(2)!).toBeGreaterThan(far.awareness.get(2)!);
    const before = near.awareness.get(2)!;
    perceive(near, ME, senses({ candidates: [] }));
    expect(near.awareness.get(2)!).toBeCloseTo(before - 0.25 * 0.2);
    for (let i = 0; i < 100; i++) perceive(near, ME, senses({ candidates: [] }));
    expect(near.awareness.has(2)).toBe(false);
  });

  it('hears a noise within its radius, once, and goes by where it was made', () => {
    const b = brain(def());
    const noises = new NoiseField(5);
    noises.emit({ x: 0, y: 0, z: 8, radius: 12, source: 7, tick: 9 }); // behind it
    noises.emit({ x: 0, y: 0, z: 30, radius: 12, source: 8, tick: 9 }); // too far
    perceive(b, ME, senses({ candidates: [], noises }));
    expect(b.awareness.get(7)).toBeCloseTo(0.6 * (1 - 8 / 12));
    expect(b.awareness.has(8)).toBe(false);
    expect(b.lastKnown).toEqual({ x: 0, z: 8 });
    const once = b.awareness.get(7)!;
    perceive(b, ME, senses({ candidates: [], noises }));
    expect(b.awareness.get(7)!).toBeLessThan(once); // not heard twice: it decays
  });

  it('ignores its own noises and its friends', () => {
    const b = brain(def());
    const noises = new NoiseField(5);
    noises.emit({ x: 0, y: 0, z: 2, radius: 12, source: 1, tick: 9 });
    noises.emit({ x: 0, y: 0, z: 2, radius: 12, source: 5, tick: 9 });
    perceive(b, ME, senses({ candidates: [], noises, sameSide: (a) => a === 5 }));
    expect(b.awareness.size).toBe(0);
    expect(b.lastKnown).toBeNull();
  });

  it('goes to look at a noise nobody made (a lure)', () => {
    const b = brain(def());
    const noises = new NoiseField(5);
    noises.emit({ x: 3, y: 0, z: 4, radius: 10, source: null, tick: 9 });
    perceive(b, ME, senses({ candidates: [], noises }));
    expect(b.awareness.size).toBe(0);
    expect(b.lastKnown).toEqual({ x: 3, z: 4 });
  });

  it('hears better or worse by its hearing', () => {
    const deaf = brain(def({ perception: { hearing: 0.5 } }));
    const noises = new NoiseField(5);
    noises.emit({ x: 0, y: 0, z: 8, radius: 12, source: 7, tick: 9 });
    perceive(deaf, ME, senses({ candidates: [], noises }));
    expect(deaf.awareness.has(7)).toBe(false); // 8 m, hears to 6
  });
});
