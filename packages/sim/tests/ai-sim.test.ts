import { EnemyType, loadGameContent, type ContentRegistry } from '@fch/content';
import { INPUT_BUTTON, type InputCommand, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND, type StaticPrimitive } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';

/*
 * The enemy AI framework in a running sim (#44): perception into states, chasing round trunks,
 * attacking through the combat core, light responses, the stalker rule, the leash, fleeing, and
 * determinism. Enemies here are test content; the game's tables are empty until #46–#50.
 */

const base = { model: 'models/test', xpTier: 1 } as const;
type EnemyFields = Parameters<typeof EnemyType.define>[0];

function content(): ContentRegistry {
  const enemies: EnemyFields[] = [
    { id: 'enemy.test-hunter', name: 'Hunter', healthMax: 60, ...base },
    {
      id: 'enemy.test-wary',
      name: 'Wary',
      healthMax: 60,
      ai: { temperament: 'WARY' },
      ...base,
    },
    {
      id: 'enemy.test-coward',
      name: 'Coward',
      healthMax: 30,
      ai: { fleeBelowHealth: 0.95 },
      ...base,
    },
    {
      id: 'enemy.test-moth',
      name: 'Moth',
      healthMax: 60,
      light: { kind: 'STUNNED_BY', threshold: 0.3, stunMs: 1500, cooldownMs: 2000 },
      ...base,
    },
    {
      id: 'enemy.test-shade',
      name: 'Shade',
      healthMax: 60,
      light: { kind: 'AVOID', threshold: 0.25 },
      ...base,
    },
    {
      id: 'enemy.test-wraith',
      name: 'Wraith',
      healthMax: 60,
      light: { kind: 'VULNERABLE_ONLY_IN', threshold: 0.25 },
      ...base,
    },
    {
      id: 'enemy.test-stalker',
      name: 'Stalker',
      healthMax: 60,
      ai: { movesOnlyWhenUnseen: true },
      perception: { sightHalfAngleDegrees: 180 },
      ...base,
    },
    {
      id: 'enemy.test-guard',
      name: 'Guard',
      healthMax: 60,
      ai: { patrolRadius: 0, leashRadius: 12 },
      ...base,
    },
  ];
  return loadGameContent().register(enemies.map((e) => EnemyType.define(e)));
}

const CONTENT = content();
const trunk = (x: number, z: number): StaticPrimitive => ({
  shape: { type: 'CYLINDER', halfHeight: 4, radius: 0.4 },
  position: { x, y: 4, z },
});

interface Arena {
  sim: Sim;
  player: number;
  /** One tick, the player holding `buttons` and looking along `yaw`. */
  step(buttons?: number, extra?: Partial<InputCommand>): void;
  run(ticks: number, buttons?: number, extra?: Partial<InputCommand>): void;
  me(): { x: number; z: number };
  pos(eid: number): { x: number; z: number };
}

function arena(
  o: { primitives?: StaticPrimitive[]; night?: boolean; seed?: string; yaw?: number } = {},
): Arena {
  const sim = createSim({
    seed: o.seed ?? 'ai',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: { ...FLAT_GROUND, primitives: o.primitives ?? [] },
    config: o.night ? { light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } } } : undefined,
  });
  const player = sim.addPlayer('p', { displayName: 'P' });
  let seq = 0;
  const step = (buttons = 0, extra: Partial<InputCommand> = {}) => {
    sim.applyInput('p', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: o.yaw ?? 0,
      pitch: 0,
      buttons,
      ...extra,
    });
    sim.tickOnce();
  };
  for (let i = 0; i < 10; i++) step();
  const pos = (eid: number) => {
    const e = sim.snapshot().entities[eid]!;
    return { x: e.transform!.x, z: e.transform!.z };
  };
  return {
    sim,
    player,
    step,
    run(ticks, buttons = 0, extra = {}) {
      for (let i = 0; i < ticks; i++) step(buttons, extra);
    },
    me: () => pos(player),
    pos,
  };
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);
const damaged = (events: readonly SimEvent[]) =>
  events.filter((e): e is Extract<SimEvent, { type: 'ENTITY_DAMAGED' }> => {
    return e.type === 'ENTITY_DAMAGED';
  });

describe('enemy AI in the sim (#44)', () => {
  it('spawns an enemy from content with a body, a faction and a mind', () => {
    const { sim, me } = arena();
    const p = me();
    const eid = sim.spawnEnemy('enemy.test-hunter', { x: p.x + 20, z: p.z });
    expect(sim.getAi(eid)).toMatchObject({ enemyId: 'enemy.test-hunter', state: 'IDLE' });
    expect(sim.physics.hasCharacter(eid)).toBe(true);
    expect(sim.getCombatant(eid)).toMatchObject({ health: 60, healthMax: 60 });
    expect(() => sim.spawnEnemy('enemy.nobody', p)).toThrow(/no enemy/);
    sim.despawnCombatant(eid);
    expect(sim.getAi(eid)).toBeUndefined();
    expect(sim.physics.hasCharacter(eid)).toBe(false);
  });

  it('sees a player in front, chases and attacks through the combat core', () => {
    const { sim, player, run, me, pos } = arena();
    const p = me();
    // 12 m in front of the player, facing it (yaw π faces +Z).
    const eid = sim.spawnEnemy('enemy.test-hunter', { x: p.x, z: p.z - 12 }, Math.PI);
    sim.events.drain();
    const states = new Set<string>();
    let hits = 0;
    for (let i = 0; i < 200 && hits === 0; i++) {
      run(1);
      states.add(sim.getAi(eid)!.state);
      hits += damaged(sim.events.drain()).filter(
        (e) => e.entityId === player && e.sourceId === eid,
      ).length;
    }
    expect(states).toContain('CHASE');
    expect(states).toContain('ATTACK');
    expect(hits).toBeGreaterThan(0);
    expect(dist(pos(eid), me())).toBeLessThan(2.5);
    expect(sim.getAi(eid)!.target).toBe(player);
  });

  it('does not see a quiet player behind it, but hears one sprint and goes to look', () => {
    const { sim, player, run, me } = arena();
    const p = me();
    // 8 m in front of the player, facing away from it (yaw 0 faces -Z).
    const eid = sim.spawnEnemy('enemy.test-wary', { x: p.x, z: p.z - 8 }, 0);
    run(40);
    expect(sim.getAi(eid)!.awareness[player]).toBeUndefined();
    // Sprint on the spot: forward into the enemy's back would also do.
    run(10, INPUT_BUTTON.SPRINT, { moveY: 0.01 });
    run(20, INPUT_BUTTON.SPRINT, { moveY: 1, yaw: Math.PI });
    const ai = sim.getAi(eid)!;
    expect(ai.awareness[player]).toBeGreaterThan(0);
    expect(['INVESTIGATE', 'IDLE', 'PATROL']).toContain(ai.state);
    // Wary: it never gives chase.
    expect(ai.state).not.toBe('CHASE');
  });

  it('goes round a wall of trunks to reach its target', () => {
    // The player stands at the camp; a wall of trunks 4 m in front, from x - 6 to x + 6.
    const probe = arena();
    const p = probe.me();
    const wall: StaticPrimitive[] = [];
    for (let x = -6; x <= 6; x += 0.8) wall.push(trunk(p.x + x, p.z - 4));
    const { sim, player, run, me, pos } = arena({ primitives: wall });
    const eid = sim.spawnEnemy('enemy.test-hunter', { x: p.x, z: p.z - 10 }, Math.PI);
    sim.events.drain();
    let reached = false;
    let throughWall = false;
    let sideways = 0;
    for (let i = 0; i < 400 && !reached; i++) {
      // The wall hides the player: it goes by what it hears.
      if (i % 10 === 0) sim.emitNoise({ x: p.x, y: 1, z: p.z }, 20, player);
      run(1);
      const e = pos(eid);
      if (Math.abs(e.z - (p.z - 4)) < 0.3 && Math.abs(e.x - p.x) < 6) throughWall = true;
      sideways = Math.max(sideways, Math.abs(e.x - p.x));
      reached = sim.getAi(eid)!.state === 'ATTACK';
    }
    expect(reached).toBe(true);
    expect(throughWall).toBe(false);
    expect(sideways).toBeGreaterThan(6); // round an end of the wall
    expect(sim.aiCost().navChunks).toBeGreaterThan(0);
    expect(dist(pos(eid), me())).toBeLessThan(2.5);
  });

  it('gives up past its leash and walks home', () => {
    const { sim, player, run, me, pos } = arena();
    const p = me();
    const home = { x: p.x, z: p.z - 10 };
    const eid = sim.spawnEnemy('enemy.test-guard', home, Math.PI);
    // Run away along +Z: the guard follows to its 12 m leash, then turns back.
    let gaveUp = false;
    for (let i = 0; i < 400 && !gaveUp; i++) {
      run(1, INPUT_BUTTON.SPRINT, { moveY: 1, yaw: Math.PI });
      const ai = sim.getAi(eid)!;
      gaveUp = ai.state === 'PATROL' && ai.target === null && dist(pos(eid), home) > 8;
    }
    expect(gaveUp).toBe(true);
    // Stand still far away: it walks home and settles there.
    run(300);
    expect(dist(pos(eid), home)).toBeLessThan(2);
    expect(sim.getAi(eid)!.awareness[player]).toBeUndefined();
  });

  it('flees once badly hurt', () => {
    const { sim, run, me, pos } = arena();
    const p = me();
    const eid = sim.spawnEnemy('enemy.test-coward', { x: p.x, z: p.z - 1.3 }, Math.PI);
    // Punch until a blow lands.
    for (let i = 0; i < 40 && sim.getCombatant(eid)!.health >= 30; i++) {
      run(1, INPUT_BUTTON.ATTACK_LIGHT);
      run(5);
    }
    expect(sim.getCombatant(eid)!.health).toBeLessThan(30);
    run(5);
    expect(sim.getAi(eid)!.state).toBe('FLEE');
    run(60);
    expect(dist(pos(eid), me())).toBeGreaterThan(8);
  });

  it('is stunned by light, stands still, and cannot be stunned again at once', () => {
    const { sim, run, me, pos } = arena({ night: true });
    const p = me();
    const eid = sim.spawnEnemy('enemy.test-moth', { x: p.x, z: p.z - 12 }, Math.PI);
    run(2);
    expect(sim.getAi(eid)!.state).not.toBe('STUNNED');
    // A campfire beside it.
    const fire = sim.spawnCombatant({
      faction: 'PROPS',
      position: { x: p.x + 1, y: 0, z: p.z - 12 },
      healthMax: 1,
    });
    sim.attachLight(fire, 'light.campfire');
    run(1);
    expect(sim.getAi(eid)!.state).toBe('STUNNED');
    const held = pos(eid);
    run(25); // 1.25 s of a 1.5 s stun
    expect(sim.getAi(eid)!.state).toBe('STUNNED');
    expect(dist(pos(eid), held)).toBeLessThan(0.05);
    run(10);
    expect(sim.getAi(eid)!.state).not.toBe('STUNNED');
    // Still lit, but on cooldown for 2 s.
    run(20);
    expect(sim.getAi(eid)!.state).not.toBe('STUNNED');
    run(30);
    expect(sim.getAi(eid)!.state).toBe('STUNNED');
  });

  it('never steps into light it avoids: it waits at the edge of the firelight', () => {
    const { sim, run, me } = arena({ night: true });
    const p = me();
    // The player stands by a campfire; the shade comes from 20 m off.
    const fire = sim.spawnCombatant({
      faction: 'PROPS',
      position: { x: p.x + 1, y: 0, z: p.z },
      healthMax: 1,
    });
    sim.attachLight(fire, 'light.campfire');
    const eid = sim.spawnEnemy('enemy.test-shade', { x: p.x, z: p.z - 20 }, Math.PI);
    // Make sure it knows: a sprint on the spot.
    let maxLit = 0;
    for (let i = 0; i < 400; i++) {
      run(1, i < 20 ? INPUT_BUTTON.SPRINT : 0, i < 20 ? { moveY: 0.01 } : {});
      maxLit = Math.max(maxLit, sim.getAi(eid)!.lit);
    }
    expect(maxLit).toBeLessThan(0.25);
    const ai = sim.getAi(eid)!;
    expect(ai.state).not.toBe('ATTACK');
  });

  it('takes no damage outside the light, and full damage in it', () => {
    const { sim, run, me } = arena({ night: true });
    const p = me();
    const eid = sim.spawnEnemy('enemy.test-wraith', { x: p.x, z: p.z - 1.3 }, Math.PI);
    const punch = () => {
      const before = sim.getCombatant(eid)!.health;
      for (let i = 0; i < 20 && sim.getCombatant(eid)!.health === before; i++) {
        sim.events.drain();
        run(1, INPUT_BUTTON.ATTACK_LIGHT);
        run(6);
        if (damaged(sim.events.drain()).some((e) => e.entityId === eid)) break;
      }
      return before - sim.getCombatant(eid)!.health;
    };
    expect(punch()).toBe(0);
    const fire = sim.spawnCombatant({
      faction: 'PROPS',
      position: { x: p.x + 1, y: 0, z: p.z - 1 },
      healthMax: 1,
    });
    sim.attachLight(fire, 'light.campfire');
    run(2);
    expect(punch()).toBeGreaterThan(0);
  });

  it('moves only while no player looks at it', () => {
    // The player faces -Z (yaw 0): a stalker 15 m ahead is watched.
    const { sim, run, me, pos } = arena();
    const p = me();
    const eid = sim.spawnEnemy('enemy.test-stalker', { x: p.x, z: p.z - 15 }, Math.PI);
    run(5);
    const held = pos(eid);
    run(60);
    expect(sim.getAi(eid)!.watched).toBe(true);
    expect(dist(pos(eid), held)).toBeLessThan(0.05);
    // Turn away: it comes.
    run(60, 0, { yaw: Math.PI });
    expect(sim.getAi(eid)!.watched).toBe(false);
    expect(dist(pos(eid), me())).toBeLessThan(dist(held, me()) - 3);
  });

  it('stops going after a target that is down (#42 decides who is)', () => {
    const { sim, player, run, me } = arena();
    const p = me();
    const eid = sim.spawnEnemy('enemy.test-hunter', { x: p.x, z: p.z - 6 }, Math.PI);
    let target: number | null = null;
    for (let i = 0; i < 100 && target === null; i++) {
      run(1);
      target = sim.getAi(eid)!.target;
    }
    expect(target).toBe(player);
    sim.removePlayer('p');
    sim.tickOnce();
    sim.tickOnce();
    const ai = sim.getAi(eid)!;
    expect(ai.target).toBeNull();
    expect(['CHASE', 'ATTACK']).not.toContain(ai.state);
  });

  it('is deterministic: the same seed and inputs give the same enemies', () => {
    const trace = () => {
      const { sim, run, me, pos } = arena({ seed: 'same' });
      const p = me();
      const ids = [
        sim.spawnEnemy('enemy.test-hunter', { x: p.x + 15, z: p.z - 10 }),
        sim.spawnEnemy('enemy.test-wary', { x: p.x - 15, z: p.z + 5 }),
        sim.spawnEnemy('enemy.test-guard', { x: p.x + 4, z: p.z + 18 }),
      ];
      const out: string[] = [];
      for (let i = 0; i < 120; i++) {
        run(1, i % 30 < 10 ? INPUT_BUTTON.SPRINT : 0, { moveY: i % 60 < 30 ? 1 : 0 });
        if (i % 20 === 0) {
          out.push(
            ids
              .map((e) => `${sim.getAi(e)!.state}@${pos(e).x.toFixed(4)},${pos(e).z.toFixed(4)}`)
              .join(' '),
          );
        }
      }
      return out;
    };
    expect(trace()).toEqual(trace());
  });
});
