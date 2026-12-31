import { EnemyType, SessionPresetType, loadGameContent } from '@fch/content';
import { SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { lookAt } from '../src/ai/lookout';
import { FLAT_GROUND, type StaticPrimitive } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * The lookout (#465): following, one member of a crew at a time turns its look to its left,
 * behind, then its right, so a threat in the open 8 to 10 m away that its owner cannot see is
 * growled at within about 4 s, from any side; one behind a wall is not. Real content (the Hollowed
 * rooted to the spot and blind, the crew deaf), flat ground, by day, away from the camp fire. The owner stands at (60, 10)
 * looking along -Z. Their view (observation.ts) is a 60 degree cone from 5.5 m behind their eyes:
 * at 9 m it takes in about 95 degrees either way, so outside it is 110 to 250 degrees round.
 */

const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);
const CREWS = {
  1: ['chihuahua.burr'],
  2: ['chihuahua.burr', 'chihuahua.moss'],
  4: ['chihuahua.burr', 'chihuahua.moss', 'chihuahua.ember', 'chihuahua.frost'],
} as const;
type Size = keyof typeof CREWS;

const loaded = new Map<string, ReturnType<typeof loadGameContent>>();

/** The content for these turns, loaded once (a sim only reads it). */
function content(turns?: number[]) {
  const key = turns ? turns.join(',') : 'default';
  const had = loaded.get(key);
  if (had) return had;
  const c = loadGameContent();
  loaded.set(key, c);
  // The crew's sight alone: it hears nothing, and the Hollowed never notices anyone (one going for
  // the owner is known to the crew another way).
  (c.require(EnemyType, 'enemy.wild-chihuahua').perception as { hearing: number }).hearing = 0;
  const blind = c.require(EnemyType, 'enemy.hollowed').perception as Record<string, number>;
  Object.assign(blind, { sightRange: 0.01, nearSenseRadius: 0, hearing: 0 });
  for (const p of c.all(SessionPresetType)) {
    const lookout = p.chihuahuaEncounters.crew.inWorld.lookout as { turnsDegrees: number[] };
    if (turns) lookout.turnsDegrees = turns;
  }
  const h = c.require(EnemyType, 'enemy.hollowed') as { walkSpeed: number; runSpeed: number };
  h.walkSpeed = 0.001;
  h.runSpeed = 0.001;
  return c;
}

/** Ticks from the threat's coming to the first growl at it (null: none in `within` seconds). */
function growlAfter(o: {
  size: Size;
  /** Degrees from the owner's look, positive to their left. */
  side: number;
  metres?: number;
  /** Ticks of the crew settling before the threat comes: where in the lookout's round it lands. */
  settle?: number;
  turns?: number[];
  walls?: StaticPrimitive[];
  within?: number;
  /** Each tick after the threat comes: the sim, the threat and the crew's bodies. */
  each?: (sim: ReturnType<typeof createSim>, h: number, crew: readonly number[]) => void;
}): number | null {
  const sim = createSim({
    seed: 'crew-lookout',
    mode: 'MULTIPLAYER',
    content: content(o.turns),
    staticWorld: { ...FLAT_GROUND, primitives: o.walls ?? [] },
    start: { players: { a: { crew: CREWS[o.size] } } },
    crewInWorld: true,
  });
  sim.addPlayer('a', { displayName: 'A' });
  const m = sim.getPlayerMotion('a')!;
  sim.setPlayerMotion('a', { ...m, x: 60, z: 10, yaw: 0, vx: 0, vy: 0, vz: 0 });
  let seq = 0;
  const events: SimEvent[] = [];
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      sim.applyInput('a', {
        seq: ++seq,
        tick: sim.tick + 1,
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons: 0,
      });
      sim.tickOnce();
      events.push(...sim.events.drain());
    }
  };
  run(ticks(3) + (o.settle ?? 0));
  expect(sim.crewBodies()).toHaveLength(o.size);
  const a = (o.side * Math.PI) / 180;
  const d = o.metres ?? 9;
  // Looking along -Z, their left is -X.
  const h = sim.spawnEnemy(
    'enemy.hollowed',
    { x: 60 - Math.sin(a) * d, z: 10 - Math.cos(a) * d },
    0,
  );
  const from = sim.tick;
  let first: number | null = null;
  events.length = 0;
  for (let t = 0; t < ticks(o.within ?? 6); t++) {
    run(1);
    o.each?.(
      sim,
      h,
      sim.crewBodies().map((b) => b.eid),
    );
    const g = events.find((e) => e.type === 'CREW_GROWLED' && e.threat === h);
    // Traced: to the end.
    if (g) first ??= g.tick - from;
    if (first !== null && !o.each) break;
  }
  return first;
}

describe('the lookout (#465)', () => {
  it('turns one member at a time, a whole round each: left, behind, right', () => {
    const rules = { turnsDegrees: [90, 180, -90], holdSeconds: 1 };
    const hz = 10;
    const seen: string[] = [];
    for (let t = 0; t < 90; t += 10) {
      const looks = [0, 1, 2].map((i) => lookAt(rules, hz, t, i, 3).look);
      // At most one member looks aside at once.
      expect(looks.filter((l) => l !== 0)).toHaveLength(1);
      const i = looks.findIndex((l) => l !== 0);
      seen.push(`${i}:${Math.round((looks[i]! * 180) / Math.PI)}`);
    }
    expect(seen).toEqual([
      '0:90',
      '0:180',
      '0:-90',
      '1:90',
      '1:180',
      '1:-90',
      '2:90',
      '2:180',
      '2:-90',
    ]);
    // A look starts once, on the hold's first tick.
    expect(lookAt(rules, hz, 30, 1, 3).starts).toBe(true);
    expect(lookAt(rules, hz, 31, 1, 3).starts).toBe(false);
    // No turns, or no members: nobody looks aside.
    expect(lookAt({ ...rules, turnsDegrees: [] }, hz, 0, 0, 1).look).toBe(0);
  });

  for (const size of [1, 2, 4] as const) {
    for (const metres of [8, 10]) {
      it(`${size} member${size > 1 ? 's' : ''}: an open threat ${metres} m away anywhere outside its owner's view (110 to 250 degrees round) is growled at within 4 s, wherever in the round it comes`, () => {
        for (const side of [110, 135, 180, -135, -110])
          for (let settle = 0; settle < ticks(3); settle += ticks(0.3)) {
            const after = growlAfter({ size, side, settle, metres });
            const at = `side ${side}, settle ${settle}`;
            expect(after, at).not.toBeNull();
            expect(after!, at).toBeLessThanOrEqual(ticks(4));
          }
      });
    }
  }

  it('it changes nothing but the growl: what it glances at, it does not go for, nor perceive', () => {
    const trace = (turns?: number[]) => {
      const out: string[] = [];
      growlAfter({
        size: 4,
        side: 180,
        turns,
        within: 8,
        each: (sim, h, crew) => {
          for (const m of crew) {
            const ai = sim.getAi(m)!;
            out.push(`${m} ${ai.state} ${ai.target} ${(ai.awareness[h] ?? 0).toFixed(3)}`);
          }
        },
      });
      return out;
    };
    const on = trace();
    expect(on.length).toBeGreaterThan(0);
    expect(on).toEqual(trace([]));
  });

  it("without it, one member facing its owner's way never sees behind them: its view ends 60 degrees short", () => {
    for (const side of [135, 180, -135])
      expect(growlAfter({ size: 1, side, turns: [] })).toBeNull();
  });

  it('not one behind a wall', () => {
    const walls: StaticPrimitive[] = [];
    for (let x = 52; x <= 68; x += 0.6)
      walls.push({
        shape: { type: 'CYLINDER', halfHeight: 4, radius: 0.4 },
        position: { x, y: 4, z: 15 },
      });
    expect(growlAfter({ size: 2, side: 180, walls })).toBeNull();
  });
});
