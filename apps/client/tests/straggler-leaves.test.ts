import { EnemyType } from '@fch/content';
import { INPUT_BUTTON } from '@fch/protocol';
import { createSim, initSim, type SimOptions } from '@fch/sim';
import { sampleHeightmap, stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/*
 * #400: a straggler who gives up at the fire (he waits at the edge of its light while the player
 * stands in it, then is sent off) must leave for good that day, and free the day for the next.
 * With the playable build's own options (`create-transport.ts`, PLAYABLE_BUILD), in its world.
 *
 * The player does what the owner does: stands 18 m out; when struck, steps into the fire's light
 * and stays 70 s; then goes back out to 15 m. All day, into the night.
 */

const TPS = 20;
const BUILD: Partial<SimOptions> = {
  mode: 'SINGLE_PLAYER',
  containersOn: true,
  campfireOn: true,
  downedRulesOn: true,
  enemySpawns: true,
  nightWavesOn: true,
  enemySpawnTuning: {
    campClearRadius: 30,
    graceSeconds: 150,
    visitPlayer: true,
    dayHoldSeconds: 20,
    dayPace: { perDay: 3, gapSeconds: 150, downedQuietSeconds: 120 },
    fireHealPerSecond: 1,
    armedGrace: { afterSeconds: 20, earliestSeconds: 150, latestSeconds: 300 },
  },
  // `enemiesPerPlayer: 1` in the build (local-host maps it to this).
  config: { ai: { population: { perPlayer: 1 } } },
  nightWaveAtLeast: 3,
};
const GAP = 150;

/** One enemy's time in the world (entity ids are reused once one is removed). */
interface Life {
  eid: number;
  enemyId: string;
  from: number;
  /** When it was sent off, where it stood then, and its distance from camp then. */
  leftAt: number | null;
  leftFrom: { x: number; z: number } | null;
  leftCampDistance: number;
  /** The nearest it came to camp after being sent off, metres. */
  nearestCampAfter: number;
  /** Blows it landed on the player after being sent off (s). */
  struckAfter: number[];
  /** When it was removed, and who observed it then. */
  goneAt: number | null;
  beaten: boolean;
  seenLast: string[];
  /** And in the picture before that. */
  seenBefore: string[];
  /** The longest he stayed in the world, sent off and seen by nobody (not at night), seconds. */
  unseenFor: number;
  unseenNow: number;
  wave: boolean;
}

function play(world: WorldData, seconds: number) {
  const sim = createSim({
    seed: SINGLE_PLAYER_SEED,
    lootSeed: 'pace',
    content: gameContent(),
    world,
    ...BUILD,
  } as SimOptions);
  const me = sim.addPlayer('ann', { displayName: 'Ann' });
  const camp = sim.craftingStation;
  const place = (x: number, z: number) => {
    const y = sampleHeightmap(world.heightmap, x, z) + 0.05;
    sim.setPlayerMotion('ann', { ...sim.getPlayerMotion('ann')!, x, y, z, vx: 0, vy: 0, vz: 0 });
  };
  place(0, -18);
  const lives: Life[] = [];
  const live = new Map<number, Life>();
  const hurt: { at: number; by: number | null }[] = [];
  const phases: { at: number; phase: string }[] = [];
  sim.events.on('ENEMIES', (e) => {
    for (const x of e.enemies) {
      if (live.has(x.entity)) continue;
      const life: Life = {
        eid: x.entity,
        enemyId: x.enemyId,
        from: e.tick / TPS,
        leftAt: null,
        leftFrom: null,
        leftCampDistance: Infinity,
        nearestCampAfter: Infinity,
        struckAfter: [],
        goneAt: null,
        beaten: false,
        seenLast: [],
        seenBefore: [],
        unseenFor: 0,
        unseenNow: 0,
        wave: false,
      };
      live.set(x.entity, life);
      lives.push(life);
      // All of him, as the sim looks: his middle, head and sides.
      const { radius, height } = gameContent().require(EnemyType, x.enemyId).body;
      sim.observe(x.entity, { height: 0.6 * height, top: 0.4 * height, radius });
    }
  });
  sim.events.on('ENTITY_DAMAGED', (e) => {
    if (e.entityId !== me) return;
    const at = e.tick / TPS;
    hurt.push({ at, by: e.sourceId });
    const life = e.sourceId === null ? undefined : live.get(e.sourceId);
    if (life?.leftAt !== null && life) life.struckAfter.push(at);
  });
  sim.events.on('ENTITY_DEFEATED', (e) => {
    const life = live.get(e.entityId);
    if (life) life.beaten = true;
  });
  // Who sees each one at the very moment it is removed.
  const despawn = sim.despawnCombatant.bind(sim);
  sim.despawnCombatant = (eid) => {
    const life = live.get(eid);
    if (life) life.seenLast = sim.observedBy(eid);
    return despawn(eid);
  };
  let seq = 0;
  const rest = { from: -1, seen: 0 };
  for (let t = 0; t < seconds * TPS; t++) {
    sim.applyInput('ann', {
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0 * INPUT_BUTTON.ATTACK_LIGHT,
      seq: ++seq,
      tick: sim.tick + 1,
    });
    // The player's last picture of each, before the tick that may remove it.
    for (const life of live.values()) life.seenBefore = sim.observedBy(life.eid);
    sim.tickOnce();
    const now = (t + 1) / TPS;
    const phase = sim.snapshot().phase;
    if (phases.at(-1)?.phase !== phase) phases.push({ at: now, phase });
    const members = new Set(sim.waves?.members() ?? []);
    for (const [eid, life] of live) {
      const view = sim.getAi(eid);
      if (!view) {
        life.goneAt = now;
        // Sent off and removed unseen within one tick: he left then.
        if (life.leftAt === null && !life.beaten && !life.wave) life.leftAt = now;
        live.delete(eid);
        continue;
      }
      if (members.has(eid)) life.wave = true;
      const at = sim.snapshot().entities[eid]?.transform;
      if (!at) continue;
      const d = Math.hypot(at.x - camp.x, at.z - camp.z);
      if (view.leaving && life.leftAt === null) {
        life.leftAt = now;
        life.leftFrom = { x: at.x, z: at.z };
        life.leftCampDistance = d;
      }
      if (life.leftAt !== null) {
        life.nearestCampAfter = Math.min(life.nearestCampAfter, d);
        // In the dark nobody sees him, but the sim keeps him while he is in front of a player at
        // all (it never takes one away in view): the one-second rule is counted outside night.
        const unseen = phase !== 'NIGHT' && sim.observedBy(eid).length === 0;
        life.unseenNow = unseen ? life.unseenNow + 1 / TPS : 0;
        life.unseenFor = Math.max(life.unseenFor, life.unseenNow);
      }
    }
    // Struck: into the fire's light for 70 s, then back out to 15 m.
    const hits = hurt.length;
    if (rest.from < 0 && hits > rest.seen) {
      rest.from = now;
      rest.seen = hits;
      place(0, -3);
    } else if (rest.from >= 0 && now >= rest.from + 70) {
      rest.from = -1;
      rest.seen = hurt.length;
      place(0, -15);
    }
  }
  return { lives, hurt, phases, camp };
}

describe('a straggler who gives up at the fire (#400)', () => {
  let world: WorldData;
  let run: ReturnType<typeof play>;
  beforeAll(async () => {
    await initSim();
    world = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), written as unknown as WorldStamp);
    // The whole first day (600 s) and its dusk (150 s), and most of the night (270 s).
    run = play(world, 1000);
    console.log(
      'stragglers',
      JSON.stringify({
        phases: run.phases,
        hurt: run.hurt,
        lives: run.lives.map((l) => ({
          ...l,
          leftFrom: l.leftFrom && { x: +l.leftFrom.x.toFixed(1), z: +l.leftFrom.z.toFixed(1) },
          leftCampDistance: +l.leftCampDistance.toFixed(1),
          nearestCampAfter: +l.nearestCampAfter.toFixed(1),
        })),
      }),
    );
  }, 600_000);

  const dayOnes = () => run.lives.filter((l) => !l.wave);
  // The day's own (the zone spawner's), sent off: the night's wave leaves by its own rule.
  const sentOff = () => dayOnes().filter((l) => l.leftAt !== null);
  const nightFrom = () => run.phases.find((p) => p.phase === 'NIGHT')?.at ?? Infinity;

  it('gives up: sent off, and never strikes again that day', () => {
    expect(sentOff().length, 'one gave up at the fire').toBeGreaterThan(0);
    for (const l of sentOff()) {
      expect(l.struckAfter, `${l.enemyId} sent off at ${l.leftAt} s`).toEqual([]);
    }
  });

  it('leaves the world once nobody sees him, at any distance and in any phase, never in view', () => {
    for (const l of sentOff()) {
      expect(l.goneAt, `${l.enemyId} sent off at ${l.leftAt} s is gone`).not.toBeNull();
      expect(l.seenBefore, `nobody saw ${l.enemyId} just before ${l.goneAt} s`).toEqual([]);
      expect(l.seenLast, `nobody saw ${l.enemyId} go at ${l.goneAt} s`).toEqual([]);
      // The pace looks once a second.
      expect(l.unseenFor, `${l.enemyId} sent off at ${l.leftAt} s, unseen`).toBeLessThanOrEqual(
        1.1,
      );
    }
  });

  it('never walks through the camp on his way out', () => {
    for (const l of sentOff()) {
      // From where he gave up he only goes further from the fire (a metre for the path's turns).
      expect(l.nearestCampAfter, `${l.enemyId} sent off at ${l.leftAt} s`).toBeGreaterThan(
        Math.min(l.leftCampDistance - 1, 12),
      );
    }
  });

  it('frees the day: the next sets out 150 s after he left', () => {
    const day = dayOnes().filter((l) => l.from < nightFrom());
    const [first] = sentOff();
    expect(first).toBeDefined();
    const next = day.find((l) => l.from > first!.from);
    expect(next, 'another comes the same day').toBeDefined();
    expect(next!.from).toBeGreaterThanOrEqual(first!.leftAt! + GAP - 1);
    // ...and not long after: the pace's gap, plus finding a spot out of sight.
    expect(next!.from).toBeLessThanOrEqual(first!.leftAt! + GAP + 30);
    expect(day.length, 'at most three by day').toBeLessThanOrEqual(3);
  });

  it('one sent off at dusk does not lower the night’s wave of three', () => {
    const dusk = run.phases.find((p) => p.phase === 'DUSK')?.at ?? Infinity;
    const atDusk = sentOff().filter((l) => l.leftAt! >= dusk - 30 && l.leftAt! < nightFrom());
    console.log(
      'sent off at dusk',
      atDusk.map((l) => l.leftAt),
    );
    const wave = run.lives.filter((l) => l.wave);
    expect(wave.length, 'the night wave').toBeGreaterThanOrEqual(3);
  });
});
