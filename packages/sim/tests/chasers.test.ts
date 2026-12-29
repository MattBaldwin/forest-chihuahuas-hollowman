import {
  EnemyType,
  loadGameContent,
  type MovesetType,
  type EnemyDef,
  type MovesetDef,
} from '@fch/content';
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

/** The game's content, its enemies swinging heavy this often. */
function content(heavyAttackShare?: number) {
  const all = loadGameContent();
  if (heavyAttackShare === undefined) return all;
  const swung = (def: EnemyDef) => ({ ...def, ai: { ...def.ai, heavyAttackShare } });
  return Object.create(all, {
    require: {
      value: (type: typeof EnemyType, id: string) =>
        type === EnemyType ? swung(all.require(type, id) as EnemyDef) : all.require(type, id),
    },
    get: {
      value: (type: typeof EnemyType, id: string) => {
        const def = all.get(type, id);
        return def && type === EnemyType ? swung(def as EnemyDef) : def;
      },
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
  { seconds = 15, enemies = 1, seed = 'chase', from = CONTENT, kind = 'enemy.hollowed' } = {},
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
    sim.spawnEnemy(kind, { x: -3, z: (k - (enemies - 1) / 2) * 1.2 }, EAST);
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
function landsWhen(
  from: typeof CONTENT,
  late: number,
  then: (since: number) => Push,
  kind = 'enemy.hollowed',
): boolean {
  const start = fight(() => WALK, { seconds: 12, from, kind }).starts[0]!;
  const at = start + late;
  const r = fight((t) => (t < at ? WALK : then(t - at)), {
    // Until the strike is over, before another can land.
    seconds: (start + 20) / 20,
    from,
    kind,
  });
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

/** Everything that goes after people on foot, whatever is added: not fliers, thieves or the guarded. */
const HUNTERS = (CONTENT.all(EnemyType) as EnemyDef[]).filter(
  (d) => !d.flight && !d.ai.thief && d.ai.temperament === 'HUNTER',
);
/** Gains at least a metre a second on someone walking (3.6 m/s): it is meant to catch them. */
const catches = (d: EnemyDef) => d.runSpeed - 3.6 >= 1;

describe('every hunter on foot in the content (#369)', () => {
  it('there are some, and some that catch a walker', () => {
    expect(HUNTERS.filter(catches).length).toBeGreaterThanOrEqual(2);
  });

  it.each(HUNTERS.map((d) => [d.id as string, d] as const))('%s', (kind, def) => {
    const walked = fight(() => WALK, { kind });
    if (catches(def)) {
      expect.soft(walked.hits[0], 'first blow on a walker').toBeLessThanOrEqual(85);
      expect.soft(walked.hits.length, 'blows on a walker').toBeGreaterThanOrEqual(4);
    }
    expect.soft(fight(() => SPRINT, { kind }).hits, 'on a sprinter').toEqual([]);
    if (walked.starts.length === 0) return;
    for (let k = 0; k < 8; k++) {
      if (k === 4) continue;
      const dodge = (since: number) => ({
        ...way(k * (QUARTER / 2)),
        buttons: since === 0 ? INPUT_BUTTON.DODGE : 0,
      });
      expect.soft(landsWhen(LIGHT, 0, dodge, kind), `a dodge, ${k * 45}°`).toBe(false);
    }
  });
});

describe('an attack cut short (#369)', () => {
  // Fists (the player's) whose quick blow makes whoever it hits reel.
  const reeling = Object.create(HEAVY, {
    require: {
      value: (type: typeof MovesetType, id: string) => {
        const def = HEAVY.require(type, id) as MovesetDef;
        return id === 'moveset.unarmed'
          ? { ...def, light: { ...def.light, hitStaggerMs: 300 } }
          : def;
      },
    },
  }) as typeof CONTENT;

  it('leaves nothing spent for the next one', () => {
    const sim = createSim({
      ...{ seed: 'cut', mode: 'MULTIPLAYER', content: reeling, staticWorld: FLAT_GROUND },
      config: { combat: { playerHealthMax: 1e5 } },
    });
    sim.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 5; i++) sim.tickOnce();
    sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0, z: 0 });
    const foe = sim.spawnEnemy('enemy.hollowed', { x: -3, z: 0 }, EAST)!;
    sim.events.drain();
    /** How far each of its attacks went, and whether a blow of ours cut it short. */
    const attacks: { went: number; cut: boolean }[] = [];
    let was = -3;
    let swingAt = -1;
    for (let t = 1; t <= 10 * SERVER_TICK_HZ; t++) {
      // Backing away from it once it is near, and striking at it once its first blow is on the way.
      const buttons = t === swingAt ? INPUT_BUTTON.ATTACK_LIGHT : 0;
      const moveY = was > -2.2 ? -1 : 0;
      const base = { moveX: 0, moveY, yaw: -EAST, pitch: 0, buttons };
      sim.applyInput('p', { seq: t, tick: sim.tick + 1, ...base });
      sim.tickOnce();
      for (const e of sim.events.drain()) {
        if (e.type === 'ATTACK_STARTED' && e.entityId === foe) {
          attacks.push({ went: 0, cut: false });
          // Its step has brought it into reach by then.
          if (attacks.length === 1) swingAt = t + 8;
        }
      }
      const { x } = sim.snapshot().entities[foe]!.transform!;
      const { action } = sim.getCombatant(foe)!;
      if (action === 'HEAVY_ATTACK') attacks.at(-1)!.went += x - was;
      if (action === 'STAGGER' && attacks.length > 0) attacks.at(-1)!.cut = true;
      was = x;
    }
    sim.dispose();
    expect(attacks[0]!.cut).toBe(true);
    expect(attacks[0]!.went).toBeGreaterThan(0.2);
    // The next one has its whole lunge again (2.6 m).
    expect(attacks[1]!.went).toBeGreaterThan(1.5);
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
