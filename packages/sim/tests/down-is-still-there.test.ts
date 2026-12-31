import { DeathRulesType, loadGameContent, worldContent } from '@fch/content';
import { SERVER_TICK_HZ as TPS, type SimEvent } from '@fch/protocol';
import { generateWorld } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * Someone down can't be gone after, but is still there, with a screen (#326): the Hollowed that
 * put the only player down was deleted in front of them within a second, since the spawner takes
 * away whoever is far from everyone it may go for.
 */

const CONTENT = loadGameContent();
const RULES = CONTENT.require(DeathRulesType, 'death-rules.player');

/** With a second ring: past what the camp keeps clear by day. */
const WORLD = generateWorld({ seed: 'still-there', ...worldContent(CONTENT) });
const PINES = { type: 'ZONE', zone: 'zone.whispering-pines' } as const;

type Spot = { x: number; z: number };
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Everyone in the forest by day, one blow from going down, and lying there for `lies` seconds. */
function forest(ids: string[], lies = 60) {
  const sim = createSim({
    seed: 'still-there',
    mode: ids.length > 1 ? 'MULTIPLAYER' : 'SINGLE_PLAYER',
    content: CONTENT,
    world: WORLD,
    enemySpawns: true,
    // Out among the pines on a later day: no quiet start, and the forest sends its own.
    start: {
      phase: 'DAY',
      day: 8,
      players: Object.fromEntries(ids.map((id) => [id, { place: PINES }])),
    },
    downedRulesOn: true,
    deathRules: { ...RULES, bleedOutSeconds: lies, aloneBleedOutSeconds: lies },
    config: { combat: { playerHealthMax: 1 } },
  });
  for (const id of ids) sim.addPlayer(id, { displayName: id });
  const events: SimEvent[] = [];
  const run = (seconds: number, until: () => boolean = () => false) => {
    for (let t = 0; t < seconds * TPS && !until(); t++) {
      sim.tickOnce();
      events.push(...sim.events.drain());
    }
  };
  const enemies = () =>
    Object.entries(sim.snapshot().entities)
      .filter(([, e]) => e.kind === 'ENEMY')
      .map(([id, e]) => ({ id: Number(id), ...e.transform! }));
  const at = (id: string): Spot => sim.getPlayerMotion(id)!;
  const put = (id: string, to: Spot & { y: number }) =>
    sim.setPlayerMotion(id, { ...sim.getPlayerMotion(id)!, ...to, vx: 0, vy: 0, vz: 0 });
  const downs = () => events.filter((e) => e.type === 'PLAYER_DOWNED').length;
  /** All of them in front of one of the forest's own, until it has put them all down. */
  const beaten = () => {
    run(180, () => enemies().length > 0);
    const foe = enemies()[0]!;
    for (const [i, id] of ids.entries()) {
      const a = foe.yaw + (i - (ids.length - 1) / 2) * 0.8;
      put(id, { x: foe.x - Math.sin(a) * 1.5, y: foe.y, z: foe.z - Math.cos(a) * 1.5 });
    }
    run(60, () => downs() === ids.length);
    expect(downs()).toBe(ids.length);
    return foe.id;
  };
  const here = (eid: number) => enemies().find((e) => e.id === eid);
  return { sim, events, run, enemies, at, put, beaten, here };
}

describe('someone down is still there (#326)', () => {
  it.each([[['ann']], [['ann', 'bob']]])('who put them down stays in the world: %j', (ids) => {
    const g = forest(ids);
    const foe = g.beaten();
    // (With everyone down the team wakes at camp after a few seconds: then it may go.)
    const woke = () => g.events.some((e) => e.type === 'PLAYER_RESPAWNED');
    let stayed = 0;
    for (; stayed < 10 * TPS; stayed++) {
      g.run(1 / TPS);
      if (woke()) break;
      expect(g.here(foe), `${stayed / TPS} s on`).toBeDefined();
    }
    expect(stayed).toBeGreaterThan(2 * TPS);
    g.sim.dispose();
  });

  it('may go once they wake at camp far from it, and never comes along', () => {
    const g = forest(['ann'], 4);
    const foe = g.beaten();
    const far = g.here(foe)!;
    expect(far).toBeDefined();
    g.run(30, () => g.events.some((e) => e.type === 'PLAYER_RESPAWNED'));
    const camp = { ...g.at('ann') };
    for (let second = 0; second < 5; second++) {
      const left = g.here(foe);
      if (left) expect(apart(left, camp)).toBeGreaterThan(20);
      g.run(1);
    }
    expect(apart(far, camp)).toBeGreaterThan(90);
    expect(g.here(foe)).toBeUndefined();
    g.sim.dispose();
  });

  it('one who lost the connection does not count', () => {
    const g = forest(['ann', 'bob']);
    const foe = g.beaten();
    g.put('bob', { x: g.at('ann').x + 500, y: 0, z: g.at('ann').z });
    g.run(2);
    expect(g.here(foe), 'ann lies next to it').toBeDefined();
    g.sim.setPlayerConnected('ann', false);
    g.run(1.1);
    expect(g.here(foe)).toBeUndefined();
    g.sim.dispose();
  });

  it('the night’s wave does not go out in front of them at dawn', () => {
    const sim = createSim({
      seed: 'still-there',
      mode: 'SINGLE_PLAYER',
      content: CONTENT,
      staticWorld: FLAT_GROUND,
      campfireOn: true,
      nightWavesOn: true,
      enemySpawns: true,
      downedRulesOn: true,
      deathRules: { ...RULES, aloneBleedOutSeconds: 60 },
      config: { combat: { playerHealthMax: 1 } },
    });
    const ann = sim.addPlayer('ann', { displayName: 'ann' });
    for (let i = 0; i < 4; i++) sim.mark!.add(ann, 'LEFT_ALIVE', { enemyId: 'enemy.hollowed' });
    sim.skipToPhase('NIGHT');
    sim.campfire!.setLit(false);
    let down = false;
    for (let t = 0; t < 180 * TPS && !down; t++) {
      sim.tickOnce();
      down = sim.events.drain().some((e) => e.type === 'PLAYER_DOWNED');
    }
    expect(down).toBe(true);
    const me = sim.getPlayerMotion('ann')!;
    const near = () =>
      sim.waves!.members().filter((eid) => {
        const p = sim.snapshot().entities[eid]?.transform;
        return p && apart(p, me) < 5;
      });
    const foe = near()[0]!;
    // Lying there they look at it.
    const p = sim.snapshot().entities[foe]!.transform!;
    const yaw = Math.atan2(-(p.x - me.x), -(p.z - me.z));
    const look = (seq: number) =>
      sim.applyInput('ann', {
        seq,
        tick: sim.tick + 1,
        moveX: 0,
        moveY: 0,
        yaw,
        pitch: 0,
        buttons: 0,
      });
    look(1);
    sim.skipToPhase('DAWN');
    for (let i = 0; i < 5; i++) {
      look(i + 2);
      sim.tickOnce();
    }
    expect(sim.waves!.members()).toContain(foe);
    sim.dispose();
  });
});
