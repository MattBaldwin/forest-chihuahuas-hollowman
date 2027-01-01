import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { createSim, initSim, startStateForScenario, type Sim } from '@fch/sim';
import { stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { TRAIL_LINE } from '../src/scenes/look-trial/layout';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/*
 * The dog by the fire (#481): from scratch, the playable's start has one real crew member. In the
 * trial's own wood it follows from the first step, along the whole trail and back, walking and
 * running, and through the trees off it, never left stuck for longer than 3 s, and it fights at its
 * owner's side by day and by night.
 */
const place = written as unknown as WorldStamp;
const bounds = place.bounds!;
const TPS = 20;
const ME = 'ann';
/**
 * Nine tenths of the time it is within this of its owner, metres (#481: about 2 to 4 m walking,
 * 6 at a run; its follow radius is 2.5), and never further than `KEEPS_WITHIN`.
 */
const MOSTLY_WITHIN = { walk: 4, run: 6 } as const;
const KEEPS_WITHIN = 8;
/** At least this share of the time it is in an upright phone's picture (its rig: 4.8 m behind, 19 degrees either side). */
const IN_PICTURE = 0.5;
/** Longest it may be further than it runs from and no nearer, seconds. */
const STUCK_SECONDS = 3;

describe('the dog by the fire, from scratch (#481)', () => {
  let world: WorldData;
  beforeAll(async () => {
    await initSim();
    world = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), place);
  });

  const start = (night = false) => {
    const content = gameContent();
    const begin = startStateForScenario(content, 'start-scenario.scratch', ME, { crew: true })!;
    const sim = createSim({
      seed: SINGLE_PLAYER_SEED,
      lootSeed: 'scratch-crew',
      mode: 'SINGLE_PLAYER',
      content,
      world,
      campfireOn: true,
      crewInWorld: true,
      start: { ...begin, ...(night ? { phase: 'NIGHT' as const } : {}) },
    });
    sim.addPlayer(ME, { displayName: 'Ann' });
    return sim;
  };
  let seq = 0;
  const step = (sim: Sim, moveY: number, yaw: number, buttons = 0): SimEvent[] => {
    sim.applyInput(ME, { moveX: 0, moveY, yaw, pitch: 0, buttons, seq: ++seq, tick: sim.tick + 1 });
    sim.tickOnce();
    return sim.events.drain();
  };
  const dog = (sim: Sim) => sim.crewBodies().filter((b) => b.owner === ME);
  const where = (sim: Sim, eid: number) => {
    const t = sim.snapshot().entities[eid]?.transform;
    return t ? { x: t.x, z: t.z } : null;
  };
  const inside = (x: number, z: number) =>
    Math.hypot((x - bounds.x) / bounds.rx, (z - bounds.z) / bounds.rz) < 1;

  it('is there from the first step, one real member, named', () => {
    const sim = start();
    step(sim, 0, 0);
    expect(dog(sim).map((b) => b.chihuahuaId)).toEqual(['chihuahua.standard']);
    expect(sim.getParty(ME).members.map((m) => [m.name, m.named])).toEqual([['Pip', true]]);
  });

  it('follows along the whole trail and back, walking and running, and through the trees', () => {
    const sim = start();
    step(sim, 0, 0);
    const [body] = dog(sim);
    // Out along the trail at a walk, back at a run; then off it among the trees, and home.
    const trail = TRAIL_LINE.filter((p) => inside(p.x, p.z));
    const legs: { to: { x: number; z: number }; run: boolean }[] = [
      ...trail.map((to) => ({ to, run: false })),
      ...[...trail].reverse().map((to) => ({ to, run: true })),
      ...[
        { x: 12, z: -14 },
        { x: -9, z: -28 },
        { x: -6, z: 4 },
        { x: 3, z: 8 },
      ]
        .filter((p) => inside(p.x, p.z))
        .map((to) => ({ to, run: false })),
    ];
    let far = 0;
    let stuck = 0;
    let longest = 0;
    let nearestAway = Infinity;
    let walked = 0;
    let placedBack = 0;
    let was = where(sim, body!.eid)!;
    const gaps = { walk: [] as number[], run: [] as number[] };
    let seen = 0;
    let all = 0;
    for (const leg of legs) {
      for (let i = 0; i < TPS * 30; i++) {
        const me = sim.getPlayerMotion(ME)!;
        if (Math.hypot(leg.to.x - me.x, leg.to.z - me.z) < 1) break;
        const yaw = Math.atan2(-(leg.to.x - me.x), -(leg.to.z - me.z));
        step(sim, 1, yaw, leg.run ? INPUT_BUTTON.SPRINT : 0);
        const after = sim.getPlayerMotion(ME)!;
        walked += Math.hypot(after.x - me.x, after.z - me.z);
        const p = where(sim, body!.eid)!;
        if (Math.hypot(p.x - was.x, p.z - was.z) > 2) placedBack++;
        was = p;
        const gap = Math.hypot(p.x - after.x, p.z - after.z);
        far = Math.max(far, gap);
        gaps[leg.run ? 'run' : 'walk'].push(gap);
        // In an upright phone's picture: ahead of the camera 4.8 m behind them, within 17 degrees.
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        const rx = p.x - (after.x - fx * 4.8);
        const rz = p.z - (after.z - fz * 4.8);
        const along = rx * fx + rz * fz;
        if (along > 2 && Math.abs(rz * fx - rx * fz) / along < Math.tan((17 * Math.PI) / 180))
          seen++;
        all++;
        // Stuck: further than it runs from its owner, and no nearer than it has been.
        if (gap > 6 && gap >= nearestAway - 0.05) stuck++;
        else stuck = 0;
        nearestAway = gap > 6 ? Math.min(nearestAway, gap) : Infinity;
        longest = Math.max(longest, stuck / TPS);
      }
    }
    expect(walked).toBeGreaterThan(200);
    expect(far).toBeLessThan(KEEPS_WITHIN);
    const tenth = (xs: number[]) =>
      [...xs].sort((a, b) => a - b)[Math.floor(0.9 * (xs.length - 1))]!;
    expect(tenth(gaps.walk)).toBeLessThanOrEqual(MOSTLY_WITHIN.walk);
    expect(tenth(gaps.run)).toBeLessThanOrEqual(MOSTLY_WITHIN.run);
    expect(seen / all).toBeGreaterThanOrEqual(IN_PICTURE);
    expect(longest).toBeLessThanOrEqual(STUCK_SECONDS);
    expect(placedBack).toBe(0);
    // One body all the way.
    expect(dog(sim).map((b) => b.eid)).toEqual([body!.eid]);
  }, 120_000);

  for (const night of [false, true]) {
    it(`fights beside its owner ${night ? 'at night' : 'by day'}`, () => {
      const sim = start(night);
      step(sim, 0, 0);
      // Out along the trail, well beyond the fire's light, the dog at their heels.
      const out = TRAIL_LINE.find((p) => p.z < -22)!;
      for (let i = 0; i < TPS * 30; i++) {
        const m = sim.getPlayerMotion(ME)!;
        if (Math.hypot(out.x - m.x, out.z - m.z) < 1) break;
        step(sim, 1, Math.atan2(-(out.x - m.x), -(out.z - m.z)));
      }
      for (let i = 0; i < TPS; i++) step(sim, 0, Math.PI);
      const me = sim.getPlayerMotion(ME)!;
      const [body] = dog(sim);
      const owner = sim.playerEntity(ME);
      // A Hollowed comes at them, on ahead along the trail.
      const foe = sim.spawnEnemy('enemy.hollowed', { x: me.x, z: me.z - 6 }, 0);
      if (process.env.PROBE) console.log('out', me.x, me.z, Math.hypot(me.x, me.z));
      let bites = 0;
      let blows = 0;
      let ticks = 0;
      for (let i = 0; i < TPS * 20 && sim.snapshot().entities[foe]; i++) {
        ticks = i;
        const m = sim.getPlayerMotion(ME)!;
        const f = where(sim, foe);
        if (!f) break;
        const yaw = Math.atan2(-(f.x - m.x), -(f.z - m.z));
        const near = Math.hypot(f.x - m.x, f.z - m.z) < 1.8;
        const swing = near && i % 12 === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0;
        for (const e of step(sim, 0, yaw, swing)) {
          if (e.type !== 'ENTITY_DAMAGED' || e.entityId !== foe || e.amount <= 0) continue;
          if (e.sourceId === body!.eid) bites++;
          if (e.sourceId === owner) blows++;
        }
      }
      if (process.env.PROBE) console.log({ night, bites, blows, seconds: ticks / TPS });
      expect(bites).toBeGreaterThan(0);
      expect(blows).toBeGreaterThan(0);
    }, 60_000);
  }
});
