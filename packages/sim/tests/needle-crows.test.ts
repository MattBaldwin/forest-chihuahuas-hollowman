import { EnemyType, loadGameContent, worldContent } from '@fch/content';
import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { generateWorld } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';

/**
 * Needle Crows (#47), the real content: perch, dive on whoever walks beneath, stab once, climb
 * back, rest, dive again. On flat ground there is no canopy, so a crow waits hovering above its
 * home (its fallback perch); the last test sits one on a real tree's crow perch.
 */

const CONTENT = loadGameContent();
const CROW = CONTENT.require(EnemyType, 'enemy.needle-crow');
const FLIGHT = CROW.flight!;
const TPS = 20;

const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

function field(player: { x: number; z: number } | null) {
  const sim: Sim = createSim({
    seed: 'crows',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
  });
  let seq = 0;
  let buttons = 0;
  let yaw = 0;
  if (player) {
    sim.addPlayer('a', { displayName: 'a' });
    // These scenes are written for players in the dark: switch the flashlight (on from the start, #375) off.
    sim.handleIntent('a', { type: 'TOGGLE_FLASHLIGHT', on: false });
    const m = sim.getPlayerMotion('a')!;
    sim.setPlayerMotion('a', { ...m, x: player.x, z: player.z, vx: 0, vy: 0, vz: 0 });
  }
  const crow = sim.spawnEnemy('enemy.needle-crow', { x: 0, z: 0 });
  const pos = (eid: number) => {
    const t = sim.snapshot().entities[eid]!.transform!;
    return { x: t.x, y: t.y, z: t.z };
  };
  return {
    sim,
    crow,
    pos,
    me: () => sim.playerEntity('a')!,
    hold(b: number, y = 0) {
      buttons = b;
      yaw = y;
    },
    run(ticks: number, each?: () => void): SimEvent[] {
      const events: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) {
        each?.();
        if (player) {
          sim.applyInput('a', {
            seq: ++seq,
            tick: sim.tick + 1,
            moveX: 0,
            moveY: 0,
            yaw,
            pitch: 0,
            buttons,
          });
        }
        sim.tickOnce();
        events.push(...sim.events.drain());
      }
      return events;
    },
  };
}

describe('Needle Crows (#47)', () => {
  it('flies up to wait above its home with no canopy about, and keeps still there', () => {
    const f = field(null);
    f.run(TPS * 4);
    const p = f.pos(f.crow);
    expect(p.y).toBeCloseTo(FLIGHT.hoverHeight, 1);
    expect(Math.hypot(p.x, p.z)).toBeLessThan(0.05);
    expect(f.sim.getAi(f.crow)!.state).toBe('PERCH');
    f.run(TPS * 2);
    expect(f.pos(f.crow).y).toBeCloseTo(p.y, 5);
  });

  it('perch → dive → stab → retreat → rest → dive again, on someone beneath it', () => {
    const f = field({ x: 2, z: 0 });
    const states: string[] = [];
    const events = f.run(TPS * 20, () => {
      const s = f.sim.getAi(f.crow)!.state;
      if (states.at(-1) !== s) states.push(s);
    });
    // The cycle, twice over.
    expect(states.slice(0, 7)).toEqual([
      'PERCH',
      'DIVE',
      'RETREAT',
      'PERCH',
      'DIVE',
      'RETREAT',
      'PERCH',
    ]);
    // Each dive is announced, scare-eligible, at the one beneath it, from up in the air.
    const dives = ofType(events, 'ENEMY_DIVED');
    expect(dives.length).toBeGreaterThanOrEqual(2);
    for (const d of dives) {
      expect(d).toMatchObject({ entityId: f.crow, targetId: f.me(), scare: true });
      expect(d.y).toBeGreaterThan(FLIGHT.hoverHeight - 0.5);
    }
    // One stab a dive, and it lands.
    const stabs = ofType(events, 'ENTITY_DAMAGED').filter(
      (e) => e.sourceId === f.crow && e.entityId === f.me(),
    );
    expect(stabs.length).toBe(dives.length);
    // It rests on its perch between dives.
    const gap = (dives[1]!.tick - dives[0]!.tick) / TPS;
    expect(gap).toBeGreaterThanOrEqual(FLIGHT.diveCooldownSeconds);
  });

  it('lands its stab on someone walking beneath it, not only on someone standing still', () => {
    const f = field({ x: 4, z: 0 });
    const walk = 3.6; // the player's walk
    let t = 0;
    const events = f.run(TPS * 20, () => {
      const m = f.sim.getPlayerMotion('a')!;
      // Back and forth under its perch.
      const x = 4 - (((walk * t++) / TPS) % 8);
      f.sim.setPlayerMotion('a', { ...m, x, z: 0, vx: -walk, vy: 0, vz: 0 });
    });
    const dives = ofType(events, 'ENEMY_DIVED');
    const stabs = ofType(events, 'ENTITY_DAMAGED').filter((e) => e.sourceId === f.crow);
    expect(dives.length).toBeGreaterThanOrEqual(2);
    expect(stabs.length).toBe(dives.length);
  });

  it('leaves alone someone it knows of who is not beneath it', () => {
    const f = field({ x: FLIGHT.diveRadius + 4, z: 0 });
    // Facing it, in plain sight: it knows they are there.
    f.hold(0, Math.atan2(FLIGHT.diveRadius + 4, 0));
    const events = f.run(TPS * 10);
    expect(ofType(events, 'ENEMY_DIVED')).toEqual([]);
    expect(f.sim.getAi(f.crow)!.state).toBe('PERCH');
  });

  it('is out of a swing’s reach on its perch', () => {
    const f = field({ x: 0.4, z: 0 });
    f.run(TPS * 3);
    // Swinging up at it, over and over, while it sits up there (before it dives).
    const events: SimEvent[] = [];
    for (let i = 0; i < 20 && f.sim.getAi(f.crow)!.state === 'PERCH'; i++) {
      f.hold(i % 2 === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0, Math.PI / 2);
      events.push(...f.run(1));
    }
    expect(ofType(events, 'ENTITY_DAMAGED').filter((e) => e.entityId === f.crow)).toEqual([]);
  });

  it('a block stops the dive: the stab is blocked and does little', () => {
    const open = field({ x: 2, z: 0 });
    const hit = ofType(open.run(TPS * 6), 'ENTITY_DAMAGED').find((e) => e.sourceId === open.crow);
    expect(hit?.blocked).toBeFalsy();
    const guarded = field({ x: 2, z: 0 });
    // Guard up, facing where it comes from (the crow is up at the origin: -X of the player).
    guarded.hold(INPUT_BUTTON.BLOCK, Math.PI / 2);
    const blocked = ofType(guarded.run(TPS * 6), 'ENTITY_DAMAGED').find(
      (e) => e.sourceId === guarded.crow,
    );
    expect(blocked?.blocked).toBe(true);
    expect(blocked!.amount).toBeLessThan(hit!.amount);
  });

  it('never dives on someone by a fire, and climbs out of light it finds itself in', () => {
    const f = field({ x: 2, z: 0 });
    const fire = f.sim.spawnCombatant({
      faction: 'PROPS',
      position: { x: 3, y: 0, z: 0 },
      healthMax: 1,
    });
    f.sim.attachLight(fire, 'light.campfire');
    expect(ofType(f.run(TPS * 10), 'ENEMY_DIVED')).toEqual([]);
    // A fire lit right under it: up and away.
    const near = field(null);
    near.run(TPS * 3);
    const lamp = near.sim.spawnCombatant({
      faction: 'PROPS',
      position: { x: 0, y: 7, z: 0.5 },
      healthMax: 1,
    });
    near.sim.attachLight(lamp, 'light.campfire');
    const states = new Set<string>();
    near.run(TPS * 2, () => states.add(near.sim.getAi(near.crow)!.state));
    expect(states).toContain('RETREAT');
  });

  it('drops to the ground when struck down', () => {
    // A crow that waits low enough to be hit: 1.2 m up.
    const low = loadGameContent().register([
      EnemyType.define({
        ...CROW,
        id: 'enemy.test-low-crow',
        flight: { ...FLIGHT, hoverHeight: 1.2 },
      }),
    ]);
    const sim = createSim({
      seed: 'low',
      mode: 'MULTIPLAYER',
      content: low,
      staticWorld: FLAT_GROUND,
    });
    const crow = sim.spawnEnemy('enemy.test-low-crow', { x: 0, z: 0 });
    for (let i = 0; i < TPS * 2; i++) sim.tickOnce();
    expect(sim.snapshot().entities[crow]!.transform!.y).toBeCloseTo(1.2, 1);
    const foe = sim.spawnCombatant({
      faction: 'PLAYERS',
      position: { x: 0, y: 0, z: 0.9 },
      yaw: 0, // faces -Z: the crow
      healthMax: 10_000,
      stats: { DAMAGE: 500 },
    });
    let down = false;
    for (let i = 0; i < 60 && !down; i++) {
      sim.setCombatantControl(foe, { buttons: i % 2 === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0 });
      sim.tickOnce();
      down = sim.events.drain().some((e) => e.type === 'ENTITY_DEFEATED' && e.entityId === crow);
    }
    expect(down).toBe(true);
    sim.setCombatantControl(foe, { buttons: 0 });
    for (let i = 0; i < TPS; i++) sim.tickOnce();
    expect(sim.snapshot().entities[crow]?.transform?.y ?? 0).toBeLessThan(0.05);
    sim.dispose();
  });

  it('sits on a tree’s crow perch in a generated forest', () => {
    // The first ring alone (#334): its trees carry crow perches like every forest ring's, and
    // it generates in a tenth of the time of the whole world.
    const content = worldContent(CONTENT);
    const world = generateWorld({
      seed: 'crows-world',
      ...content,
      zones: content.zones.filter((z) => z.ring === 1),
    });
    const sim = createSim({ seed: 'crows-world', mode: 'MULTIPLAYER', content: CONTENT, world });
    const terrain = sim.terrain!;
    // Somewhere in the forest with crow perches about: the first tree that has one.
    let home: { x: number; z: number } | null = null;
    const reach = world.radius - 20;
    for (let x = -reach; x <= reach && !home; x += 20) {
      for (let z = -reach; z <= reach && !home; z += 20) {
        if (Math.hypot(x, z) > reach) continue;
        if (terrain.perchesNear(x, z, 10, 'crow').length > 0) home = { x, z };
      }
    }
    expect(home).not.toBeNull();
    const crow = sim.spawnEnemy('enemy.needle-crow', home!);
    for (let i = 0; i < TPS * 15; i++) sim.tickOnce();
    const t = sim.snapshot().entities[crow]!.transform!;
    const perches = terrain.perchesNear(home!.x, home!.z, FLIGHT.perchRadius, 'crow');
    const nearest = Math.min(...perches.map((p) => Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z)));
    expect(nearest).toBeLessThan(0.35);
    expect(sim.getAi(crow)!.state).toBe('PERCH');
    sim.dispose();
  });
});
