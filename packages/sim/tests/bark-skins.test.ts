import { MovesetType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { combatMotion } from '../src/ai/runtime';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';

/**
 * Bark Skins (#48), the real content, through the shared observation system (#45) and the AI.
 * Two players by day on flat ground, so whoever faces it observes it.
 */

const CONTENT = loadGameContent().register([
  // A torch-like blow for the fire test: the same swing as bare fists, burning.
  MovesetType.define({
    id: 'moveset.test-burning-fists',
    damageType: 'FIRE',
    hitRadius: 0.25,
    light: {
      windupMs: 150,
      activeMs: 100,
      recoveryMs: 200,
      damageMultiplier: 1,
      staminaCost: 8,
      arcDegrees: 30,
    },
    heavy: {
      windupMs: 400,
      activeMs: 100,
      recoveryMs: 350,
      damageMultiplier: 2.2,
      staminaCost: 18,
      arcDegrees: 20,
    },
  }),
]);

/** Yaw that faces from `a` to `b` (sim convention: yaw 0 faces -Z). */
const facing = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.atan2(-(b.x - a.x), -(b.z - a.z));
const AWAY = (y: number) => y + Math.PI;

interface Field {
  sim: Sim;
  bark: number;
  /** Players' yaws this tick, by id. */
  look: Record<string, number>;
  run(ticks: number): SimEvent[];
  pos(eid: number): { x: number; z: number };
  player(id: string): number;
}

function field(
  players: Record<string, { x: number; z: number }>,
  barkAt = { x: 0, z: -15 },
): Field {
  const sim = createSim({
    seed: 'bark',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
  });
  const look: Record<string, number> = {};
  const seq: Record<string, number> = {};
  for (const [id, at] of Object.entries(players)) {
    sim.addPlayer(id, { displayName: id });
    const m = sim.getPlayerMotion(id)!;
    sim.setPlayerMotion(id, { ...m, x: at.x, z: at.z, vx: 0, vy: 0, vz: 0 });
    look[id] = facing(at, barkAt);
    seq[id] = 0;
  }
  const bark = sim.spawnEnemy('enemy.bark-skin', { x: barkAt.x, z: barkAt.z });
  const pos = (eid: number) => {
    const e = sim.snapshot().entities[eid]!;
    return { x: e.transform!.x, z: e.transform!.z };
  };
  return {
    sim,
    bark,
    look,
    pos,
    player: (id) => sim.playerEntity(id)!,
    run(ticks) {
      const events: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) {
        for (const id of Object.keys(players)) {
          sim.applyInput(id, {
            seq: ++seq[id]!,
            tick: sim.tick + 1,
            moveX: 0,
            moveY: 0,
            yaw: look[id]!,
            pitch: 0,
            buttons: 0,
          });
        }
        sim.tickOnce();
        events.push(...sim.events.drain());
      }
      return events;
    },
  };
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);
const hitsOn = (events: readonly SimEvent[], eid: number) =>
  events.filter(
    (e): e is Extract<SimEvent, { type: 'ENTITY_DAMAGED' }> =>
      e.type === 'ENTITY_DAMAGED' && e.entityId === eid,
  );

describe('Bark Skins (#48)', () => {
  it('moves only while no player observes it, whichever of several players that is', () => {
    const A = { x: 0, z: 0 };
    const B = { x: 8, z: 0 };
    const f = field({ a: A, b: B });
    const start = f.pos(f.bark);
    // A looks away, B looks at it: B alone holds it.
    f.look.a = AWAY(f.look.a!);
    f.run(90);
    expect(f.sim.observedBy(f.bark)).toEqual(['b']);
    expect(f.sim.getAi(f.bark)!.watched).toBe(true);
    expect(dist(f.pos(f.bark), start)).toBeLessThan(0.05);
    // B turns away too: nobody observes it, and it comes.
    f.look.b = AWAY(f.look.b!);
    f.run(45);
    expect(f.sim.observedBy(f.bark)).toEqual([]);
    const moved = f.pos(f.bark);
    expect(dist(moved, start)).toBeGreaterThan(1);
    // A turns back: held again, wherever it got to.
    f.look.a = facing(A, moved);
    f.run(2);
    const held = f.pos(f.bark);
    f.run(60);
    expect(f.sim.observedBy(f.bark)).toEqual(['a']);
    expect(dist(f.pos(f.bark), held)).toBeLessThan(0.05);
    // Both look: held by both.
    f.look.b = facing(B, held);
    f.run(2);
    expect(f.sim.observedBy(f.bark)).toEqual(['a', 'b']);
    f.sim.dispose();
  });

  it('passes for a tree while it waits, and drops it to strike', () => {
    // A player watches it from too far to reach: it holds, a tree, and hits nobody.
    const P = { x: 0, z: 0 };
    const f = field({ p: P }, { x: 0, z: -6 });
    const events = f.run(150);
    expect(f.sim.getAi(f.bark)).toMatchObject({ watched: true, disguised: true });
    expect(hitsOn(events, f.player('p'))).toHaveLength(0);
    f.sim.dispose();
  });

  it('strikes whoever walks within reach while they look right at it, never moving', () => {
    const P = { x: 0, z: 0 };
    const at = { x: 0, z: -1.6 };
    const f = field({ p: P }, at);
    let hits = 0;
    let unmasked = false;
    for (let i = 0; i < 180 && hits === 0; i++) {
      hits += hitsOn(f.run(1), f.player('p')).length;
      expect(f.sim.observedBy(f.bark)).toEqual(['p']);
      unmasked ||= f.sim.getAi(f.bark)!.disguised === false;
    }
    expect(hits).toBeGreaterThan(0);
    expect(unmasked).toBe(true); // it is not a tree while it swings
    expect(dist(f.pos(f.bark), at)).toBeLessThan(0.05);
    f.sim.dispose();
  });

  it('is moved by nothing it does while held, not even its own attack', () => {
    // A dodge drives a body today; #310 makes swings step too. Held, a body takes none of it.
    const dodge = { overrideVx: 0, overrideVz: -6 };
    expect(combatMotion(true, dodge)).toBeNull();
    expect(combatMotion(false, dodge)).toEqual({ x: 0, z: -6 });
    expect(combatMotion(false, { overrideVx: null, overrideVz: null })).toBeNull();
  });

  it('is pinned and unmasked while revealed, even unobserved', () => {
    const P = { x: 0, z: 0 };
    const f = field({ p: P });
    f.look.p = AWAY(f.look.p!);
    f.run(5);
    f.sim.applyStatus(f.bark, 'REVEALED', 2);
    const start = f.pos(f.bark);
    f.run(35); // within the 2 s (40 ticks at 20 Hz)
    expect(f.sim.hasStatus(f.bark, 'REVEALED')).toBe(true);
    expect(f.sim.observedBy(f.bark)).toEqual([]);
    expect(f.sim.getAi(f.bark)).toMatchObject({ watched: true, disguised: false });
    expect(dist(f.pos(f.bark), start)).toBeLessThan(0.05);
    // It lapses by itself: free and disguised again, it comes.
    f.run(60);
    expect(f.sim.hasStatus(f.bark, 'REVEALED')).toBe(false);
    expect(f.sim.getAi(f.bark)!.disguised).toBe(true);
    expect(dist(f.pos(f.bark), start)).toBeGreaterThan(1);
    f.sim.dispose();
  });

  it('takes bonus fire damage: a burning blow does three times what bark lets a plain one do', () => {
    const blow = (moveset: string) => {
      const f = field({ p: { x: 30, z: 30 } }, { x: 0, z: 0 });
      f.sim.applyStatus(f.bark, 'REVEALED', 60); // hold it still for the test
      const foe = f.sim.spawnCombatant({
        faction: 'PLAYERS',
        position: { x: 0, y: 0, z: 1.2 },
        yaw: 0, // faces -Z: the Bark Skin
        healthMax: 10_000,
        stats: { DAMAGE: 20 },
        moveset,
      });
      f.sim.setCombatantControl(foe, { buttons: INPUT_BUTTON.ATTACK_LIGHT });
      for (let i = 0; i < 60; i++) {
        const hit = hitsOn(f.run(1), f.bark)[0];
        if (hit) {
          f.sim.dispose();
          return hit.amount;
        }
        f.sim.setCombatantControl(foe, { buttons: i % 2 === 0 ? 0 : INPUT_BUTTON.ATTACK_LIGHT });
      }
      f.sim.dispose();
      throw new Error('no blow landed');
    };
    const fire = blow('moveset.test-burning-fists');
    const plain = blow('moveset.unarmed');
    // FIRE resist -1 takes 2×; PHYSICAL 0.35 lets 0.65× through: about 3× either way round.
    expect(fire / plain).toBeCloseTo(2 / 0.65, 1);
  });
});
