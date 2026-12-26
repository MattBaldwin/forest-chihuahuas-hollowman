import { EnemyType, loadGameContent, type EnemyDef } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type InputCommand } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { lungeSpeed } from '../src/ai/lunge';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * Attackers that move through their swing (#369): walking away from the Hollowed is no escape,
 * sprinting is, and a dodge or a step aside still beats the blow.
 */

/** Yaw that looks along +X, the way the player leaves; the enemies start 3 m behind. */
const EAST = -Math.PI / 2;
const QUARTER = Math.PI / 2;

/** The game's content, its Hollowed swinging heavy this often. */
function content(heavyAttackShare?: number) {
  const all = loadGameContent();
  const def = all.require(EnemyType, 'enemy.hollowed') as EnemyDef;
  if (heavyAttackShare === undefined) return all;
  const ai = { ...def.ai, heavyAttackShare };
  return Object.create(all, {
    require: {
      value: (type: typeof EnemyType, id: string) =>
        id === def.id ? { ...def, ai } : all.require(type, id),
    },
    get: {
      value: (type: typeof EnemyType, id: string) =>
        id === def.id ? { ...def, ai } : all.get(type, id),
    },
  }) as typeof all;
}
const CONTENT = content();
const LIGHT = content(0);
const HEAVY = content(1);

type Push = Partial<InputCommand>;
const STILL: Push = {};
const WALK: Push = { moveY: 1 };
const SPRINT: Push = { moveY: 1, buttons: INPUT_BUTTON.SPRINT };

/** Ticks at which blows start and land on a player who does `push(tick)`, for `seconds`. */
function fight(
  push: (tick: number) => Push,
  { seconds = 15, enemies = 1, seed = 'chase', from = CONTENT } = {},
) {
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: from,
    staticWorld: FLAT_GROUND,
    // Enough health to count every blow.
    config: { combat: { playerHealthMax: 1e5 } },
  });
  sim.addPlayer('p', { displayName: 'P' });
  for (let i = 0; i < 5; i++) sim.tickOnce();
  const me = sim.getPlayerMotion('p')!;
  sim.setPlayerMotion('p', { ...me, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
  for (let k = 0; k < enemies; k++) {
    sim.spawnEnemy('enemy.hollowed', { x: -3, z: (k - (enemies - 1) / 2) * 1.2 }, EAST);
  }
  sim.events.drain();
  const starts: number[] = [];
  const hits: number[] = [];
  for (let t = 1; t <= seconds * SERVER_TICK_HZ; t++) {
    const base = {
      seq: t,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: EAST,
      pitch: 0,
      buttons: 0,
    };
    sim.applyInput('p', { ...base, ...push(t) });
    sim.tickOnce();
    for (const e of sim.events.drain()) {
      if (e.type === 'ATTACK_STARTED') starts.push(t);
      if (e.type === 'ENTITY_DAMAGED') hits.push(t);
    }
  }
  return { starts, hits };
}

/** Whether the first blow at a walker lands when they do `then` from `late` ticks after it starts. */
function landsWhen(from: typeof CONTENT, late: number, then: (since: number) => Push): boolean {
  const start = fight(() => WALK, { seconds: 5, from }).starts[0]!;
  const at = start + late;
  const r = fight((t) => (t < at ? WALK : then(t - at)), { seconds: (start + 12) / 20, from });
  return r.hits.length > 0;
}
const way = (angle: number): Push => ({ moveX: Math.sin(angle), moveY: Math.cos(angle) });

describe('chasing someone who leaves (#369)', () => {
  it('lands a first blow on a walker within 4 s, and then regularly', () => {
    for (const seed of ['a', 'b', 'c']) {
      const { hits } = fight(() => WALK, { seed });
      expect(hits[0]).toBeLessThanOrEqual(4 * SERVER_TICK_HZ);
      expect(hits.length).toBeGreaterThanOrEqual(4);
      expect(hits.length).toBeLessThanOrEqual(8);
    }
  });

  it('never touches a sprinter', () => {
    for (const enemies of [1, 3]) expect(fight(() => SPRINT, { enemies }).hits).toEqual([]);
  });

  it('is no harsher to someone standing still: 12 blows in 15 s, as before', () => {
    expect(fight(() => STILL).hits.length).toBeLessThanOrEqual(12);
  });

  it('two or three at once land less on a walker than on someone standing still', () => {
    for (const enemies of [2, 3]) {
      const walking = fight(() => WALK, { enemies }).hits.length;
      expect(walking).toBeLessThan(fight(() => STILL, { enemies }).hits.length * 0.75);
    }
  });
});

describe('getting out of the way of a lunge (#369)', () => {
  const dodge = (angle: number) => (since: number) => ({
    ...way(angle),
    buttons: since === 0 ? INPUT_BUTTON.DODGE : 0,
  });

  it('a dodge as the blow starts beats it, whichever way', () => {
    for (let k = 0; k < 8; k++) {
      expect.soft(landsWhen(LIGHT, 0, dodge(k * (QUARTER / 2))), `light, ${k * 45}°`).toBe(false);
      // Straight back into a heavy ends in front of it as it lands, lunge or not.
      if (k === 4) continue;
      expect.soft(landsWhen(HEAVY, 0, dodge(k * (QUARTER / 2))), `heavy, ${k * 45}°`).toBe(false);
    }
  });

  it('a step aside beats a heavy, even a little late; walking on does not', () => {
    expect(landsWhen(HEAVY, 0, () => WALK)).toBe(true);
    for (const side of [QUARTER, -QUARTER]) {
      for (const late of [0, 2]) expect.soft(landsWhen(HEAVY, late, () => way(side))).toBe(false);
    }
  });
});

describe('lungeSpeed', () => {
  const a = { windup: 3, active: 2, lungeMax: 0.8, leadMax: 4 };
  const near = { ahead: 1.2, away: 0, want: 1.2 };

  it('stands when the target is in reach, or comes closer', () => {
    expect(lungeSpeed(a, 0, 0, near, 5.6)).toBe(0);
    expect(lungeSpeed(a, 0, 0, { ...near, away: -3 }, 5.6)).toBe(0);
  });

  it('keeps pace with a target that walks off, no faster than it runs', () => {
    expect(lungeSpeed(a, 0, 0, { ...near, away: 3.6 }, 5.6)).toBeCloseTo(3.6);
    expect(lungeSpeed(a, 0, 0, { ...near, ahead: 5 }, 5.6)).toBe(5.6);
  });

  it('stops when the lunge is spent or the strike is over, and does nothing without one', () => {
    const off = { ...near, away: 3.6 };
    expect(lungeSpeed(a, 2, 0.8, off, 5.6)).toBe(0);
    expect(lungeSpeed(a, 5, 0, off, 5.6)).toBe(0);
    expect(lungeSpeed({ windup: 3, active: 2 }, 0, 0, off, 5.6)).toBe(0);
  });
});
