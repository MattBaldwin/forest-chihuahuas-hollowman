import { EnemyType, loadGameContent, type ContentRegistry } from '@fch/content';
import { INPUT_BUTTON, type InputCommand, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { DEFAULT_OBSERVATION } from '../src/observation/observation';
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
    // On the players' side (#66 companions): the same framework, another faction.
    { id: 'enemy.test-ally', name: 'Ally', healthMax: 200, faction: 'PLAYERS', ...base },
    {
      id: 'enemy.test-ally-stalker',
      name: 'Ally stalker',
      healthMax: 200,
      faction: 'PLAYERS',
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
  // These scenes are written for players in the dark: switch the flashlight (on from the start, #375) off.
  sim.handleIntent('p', { type: 'TOGGLE_FLASHLIGHT', on: false });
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

  it('goes after whoever struck it from behind and walked off (#389)', () => {
    const { sim, player, run, me, pos } = arena();
    const p = me();
    // Its back to the player, who strikes once and backs away.
    const eid = sim.spawnEnemy('enemy.test-hunter', { x: p.x, z: p.z - 1.2 }, 0);
    sim.events.drain();
    run(1, INPUT_BUTTON.ATTACK_LIGHT);
    let blow: { x: number; z: number } | null = null;
    for (let i = 0; i < 20 && !blow; i++) {
      run(1);
      if (damaged(sim.events.drain()).some((e) => e.entityId === eid && e.sourceId === player))
        blow = me();
    }
    expect(blow).not.toBeNull();
    const struckAt = pos(eid);
    run(5, 0, { moveY: -1 });
    const known = sim.getAi(eid)!.lastKnown!;
    expect(dist(known, struckAt)).toBeGreaterThan(0.9);
    run(75, 0, { moveY: -1 });
    expect(dist(pos(eid), struckAt)).toBeGreaterThan(4);
  });

  it('knows where the blow came from, not where its attacker goes (#389)', () => {
    const { sim, player, run, me, pos } = arena();
    const p = me();
    // Far out of its sight, behind it: a blow is all it has to go by.
    const eid = sim.spawnEnemy('enemy.test-guard', { x: p.x, z: p.z - 11 }, 0);
    const other = sim.spawnEnemy('enemy.test-guard', { x: p.x + 5, z: p.z - 11 }, 0);
    const from = me();
    const at = pos(eid);
    sim.events.emit({
      type: 'ENTITY_DAMAGED',
      tick: sim.tick,
      entityId: eid,
      sourceId: player,
      amount: 1,
    });
    run(5, 0, { moveX: 1 });
    expect(dist(me(), from)).toBeGreaterThan(0.3);
    expect(dist(sim.getAi(eid)!.lastKnown!, from)).toBeLessThan(0.05);
    // Whoever stands by hears it where the one struck stands.
    expect(dist(sim.getAi(other)!.lastKnown!, at)).toBeLessThan(0.05);
  });

  it('learns nothing new from damage without a source, or from its own side (#389)', () => {
    const { sim, run, me, pos } = arena();
    const p = me();
    const eid = sim.spawnEnemy('enemy.test-guard', { x: p.x, z: p.z - 15 }, 0);
    const friend = sim.spawnEnemy('enemy.test-guard', { x: p.x + 14, z: p.z - 15 }, 0);
    const hurt = (sourceId: number | null) =>
      sim.events.emit({
        type: 'ENTITY_DAMAGED',
        tick: sim.tick,
        entityId: eid,
        sourceId,
        amount: 1,
      });
    hurt(friend);
    run(5);
    expect(sim.getAi(eid)!.lastKnown).toBeNull();
    hurt(null);
    run(5);
    expect(dist(sim.getAi(eid)!.lastKnown!, pos(eid))).toBeLessThan(0.5);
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

  it('runs the plain test enemy from the game content, with no test-only settings', () => {
    const { sim, player, run, me } = arena();
    const p = me();
    const eid = sim.spawnEnemy('enemy.practice-hollowed', { x: p.x, z: p.z - 10 }, Math.PI);
    sim.events.drain();
    let hits = 0;
    let started: Extract<SimEvent, { type: 'ATTACK_STARTED' }> | undefined;
    for (let i = 0; i < 300 && hits === 0; i++) {
      run(1);
      const events = sim.events.drain();
      started ??= events.find(
        (e): e is Extract<SimEvent, { type: 'ATTACK_STARTED' }> =>
          e.type === 'ATTACK_STARTED' && e.entityId === eid,
      );
      hits += damaged(events).filter((e) => e.entityId === player && e.sourceId === eid).length;
    }
    expect(hits).toBeGreaterThan(0);
    // The slower of its own limit (120) and its move's (#369).
    expect(started?.turnRate).toBeCloseTo((60 * Math.PI) / 180);
  });

  it('announces each attack with its move, facing and turn limit, and commits to the strike (#310)', () => {
    const { sim, player, step, me } = arena();
    const p = me();
    const eid = sim.spawnEnemy('enemy.test-hunter', { x: p.x, z: p.z - 1.2 }, Math.PI);
    sim.events.drain();
    type Started = Extract<SimEvent, { type: 'ATTACK_STARTED' }>;
    let started: Started | undefined;
    for (let i = 0; i < 200 && !started; i++) {
      step();
      started = sim.events
        .drain()
        .find((e): e is Started => e.type === 'ATTACK_STARTED' && e.entityId === eid);
    }
    expect(started).toBeDefined();
    expect(started!.move).toMatch(/^moveset\.[a-z0-9-]+:(LIGHT|HEAVY)$/);
    expect(Number.isFinite(started!.yaw)).toBe(true);
    expect(started!.turnRate).toBeCloseTo((60 * Math.PI) / 180);
    // From the strike to the attack's end it turns no more, however the player moves round it.
    const windup = Math.round(started!.windupMs / 50);
    const rest = Math.round((started!.activeMs + started!.recoveryMs) / 50);
    const yaw = () => sim.snapshot().entities[eid]!.transform!.yaw;
    for (let i = 1; i < windup; i++) step(0, { moveX: 1 });
    const committed = yaw();
    for (let i = 0; i < rest - 1; i++) {
      step(0, { moveX: 1 });
      expect(yaw()).toBe(committed);
    }
    // A player's attack carries its move and facing, and no turn limit.
    sim.events.drain();
    let mine: Started | undefined;
    for (let i = 0; i < 40 && !mine; i++) {
      step(i === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0);
      mine = sim.events
        .drain()
        .find((e): e is Started => e.type === 'ATTACK_STARTED' && e.entityId === player);
    }
    expect(mine?.move).toMatch(/:LIGHT$/);
    expect(mine).not.toHaveProperty('turnRate');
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

  it('backs off from a goal it cannot reach: few searches, and it waits at the closest point', () => {
    // A closed ring of trunks round a noise it wants to look at.
    const centre = { x: 0, z: -14 };
    const ring: StaticPrimitive[] = [];
    for (let a = 0; a < 40; a++) {
      const t = (a / 40) * 2 * Math.PI;
      ring.push(trunk(centre.x + 3 * Math.cos(t), centre.z + 3 * Math.sin(t)));
    }
    const { sim, run, pos } = arena({ primitives: ring });
    const eid = sim.spawnEnemy('enemy.test-wary', { x: centre.x + 12, z: centre.z });
    run(2);
    let searches = 0;
    for (let i = 0; i < 400; i++) {
      // The noise keeps coming from inside the ring, so it never stops wanting to go there.
      if (i % 40 === 0) sim.emitNoise({ x: centre.x, y: 1, z: centre.z }, 40);
      run(1);
      searches += sim.aiCost().pathSearches;
    }
    // 20 s: a search a second would be about 20; backing off (0.5, 1, 2, 4, 8 s) keeps it to a few.
    expect(searches).toBeGreaterThan(0);
    expect(searches).toBeLessThanOrEqual(7);
    // It went as close as it could and waits there, at the ring.
    expect(dist(pos(eid), centre)).toBeLessThan(5);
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
    // Stand still far away, beyond its leash and in plain view: it walks home, settles there and
    // pays the player no more attention (it would only be led off its leash again).
    run(400);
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

  it('answers the flashlight only where its drawn beam reaches, and never through a trunk', () => {
    // Four moths 8 m ahead, facing the player: one behind a trunk, one in the open inside the
    // beam, one 16.5° off its axis (past the sideways beam's 16°, inside the 38° beam an upright
    // phone draws: the sim errs toward the player), and one 23° off it, outside every drawn beam.
    const probe = arena({ night: true });
    const p = probe.me();
    const { sim, run } = arena({ night: true, primitives: [trunk(p.x, p.z - 4)] });
    const hidden = sim.spawnEnemy('enemy.test-moth', { x: p.x, z: p.z - 8 }, Math.PI);
    const open = sim.spawnEnemy('enemy.test-moth', { x: p.x + 1.5, z: p.z - 8 }, Math.PI);
    const edge = sim.spawnEnemy(
      'enemy.test-moth',
      { x: p.x - 8 * Math.tan((16.5 * Math.PI) / 180), z: p.z - 8 },
      Math.PI,
    );
    const wide = sim.spawnEnemy(
      'enemy.test-moth',
      { x: p.x - 8 * Math.tan((23 * Math.PI) / 180), z: p.z - 8 },
      Math.PI,
    );
    run(1);
    expect(sim.handleIntent('p', { type: 'TOGGLE_FLASHLIGHT', on: true })).toEqual({ ok: true });
    run(2);
    expect(sim.getAi(open)!.state).toBe('STUNNED');
    expect(sim.getAi(edge)!.state).toBe('STUNNED');
    expect(sim.getAi(hidden)!.state).not.toBe('STUNNED');
    expect(sim.getAi(wide)!.state).not.toBe('STUNNED');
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
    let blows: ReturnType<typeof damaged> = [];
    const punch = () => {
      const before = sim.getCombatant(eid)!.health;
      for (let i = 0; i < 20 && sim.getCombatant(eid)!.health === before; i++) {
        sim.events.drain();
        run(1, INPUT_BUTTON.ATTACK_LIGHT);
        run(6);
        blows = damaged(sim.events.drain()).filter((e) => e.entityId === eid);
        if (blows.length > 0) break;
      }
      return before - sim.getCombatant(eid)!.health;
    };
    expect(punch()).toBe(0);
    // The blow landed and says why it did nothing, so the client can show it.
    expect(blows[0]).toMatchObject({ amount: 0, immune: 'UNLIT' });
    const fire = sim.spawnCombatant({
      faction: 'PROPS',
      position: { x: p.x + 1, y: 0, z: p.z - 1 },
      healthMax: 1,
    });
    sim.attachLight(fire, 'light.campfire');
    run(2);
    expect(punch()).toBeGreaterThan(0);
    expect(blows[0]).not.toHaveProperty('immune');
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
    run(30, 0, { yaw: Math.PI });
    expect(sim.getAi(eid)!.watched).toBe(false);
    expect(dist(pos(eid), me())).toBeLessThan(dist(held, me()) - 3);
    // Until the camera behind the player would show it (#45): it holds just inside that view.
    run(60, 0, { yaw: Math.PI });
    expect(sim.getAi(eid)!.watched).toBe(true);
    const behind = dist(pos(eid), me());
    expect(behind).toBeGreaterThan(4);
    expect(behind).toBeLessThan(DEFAULT_OBSERVATION.viewBack + 0.5);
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

  it('works for creatures on the players\u2019 side: hunts the Hollow, never a player (#66)', () => {
    const { sim, player, run, me } = arena();
    const p = me();
    const ally = sim.spawnEnemy('enemy.test-ally', { x: p.x + 2, z: p.z }, 0);
    const foe = sim.spawnEnemy('enemy.test-hunter', { x: p.x + 2, z: p.z - 14 }, Math.PI);
    sim.events.drain();
    let allyHits = 0;
    for (let i = 0; i < 400 && allyHits === 0; i++) {
      run(1);
      expect(sim.getAi(ally)!.target).not.toBe(player);
      const blows = damaged(sim.events.drain()).filter((e) => e.sourceId === ally);
      expect(blows.every((e) => e.entityId === foe)).toBe(true);
      allyHits += blows.length;
    }
    expect(allyHits).toBeGreaterThan(0);
    expect(sim.getAi(ally)!.target).toBe(foe);
  });

  it('a friendly stalker is not held still by its own side looking at it', () => {
    const { sim, run, me, pos } = arena();
    const p = me();
    // The player faces -Z, straight at it; a Hollow beyond it to go after.
    const ally = sim.spawnEnemy('enemy.test-ally-stalker', { x: p.x, z: p.z - 6 }, 0);
    sim.spawnEnemy('enemy.test-hunter', { x: p.x, z: p.z - 18 }, Math.PI);
    const start = pos(ally);
    run(40);
    expect(sim.getAi(ally)!.watched).toBe(false);
    expect(dist(pos(ally), start)).toBeGreaterThan(1);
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
