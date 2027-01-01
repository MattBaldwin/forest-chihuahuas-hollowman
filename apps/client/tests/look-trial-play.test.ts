import { readFileSync } from 'node:fs';
import { ContainerType } from '@fch/content';
import { INPUT_BUTTON } from '@fch/protocol';
import { createSim, initSim, type Sim } from '@fch/sim';
import { containerSites } from '@fch/sim/loot-sites';
import { sampleHeightmap, stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { InteractionTargets } from '../src/scenes/gathering/interaction-targets';
import { TRAIL_LINE } from '../src/scenes/look-trial/layout';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/*
 * The game played in the trial's place (#315): the simulation alone, with the place stamped into
 * single player's world as the workers do it. What is drawn stands where these bodies do
 * (`look-trial-stamp.test.ts`).
 */
const place = (process.env['STAMP']
  ? JSON.parse(readFileSync(process.env['STAMP'], 'utf8'))
  : written) as unknown as WorldStamp;
const bounds = place.bounds!;
const TPS = 20;
const TRUNK = 6;

describe('a game in the trial’s place', () => {
  let world: WorldData;
  beforeAll(async () => {
    await initSim();
    world = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), place);
  });

  const start = (on: Partial<Parameters<typeof createSim>[0]> = {}): Sim => {
    const sim = createSim({
      seed: SINGLE_PLAYER_SEED,
      lootSeed: 'trial',
      mode: 'SINGLE_PLAYER',
      content: gameContent(),
      world,
      containersOn: true,
      campfireOn: true,
      ...on,
    });
    sim.addPlayer('ann', { displayName: 'Ann' });
    return sim;
  };
  const put = (sim: Sim, x: number, z: number) => {
    const y = sampleHeightmap(world.heightmap, x, z) + 0.05;
    sim.setPlayerMotion('ann', { ...sim.getPlayerMotion('ann')!, x, y, z, vx: 0, vy: 0, vz: 0 });
  };
  let seq = 0;
  /** Walks towards (x, z) for `ticks`, and says how near to it they ever came. */
  const walk = (sim: Sim, x: number, z: number, ticks: number): number => {
    let nearest = Infinity;
    for (let i = 0; i < ticks; i++) {
      const me = sim.getPlayerMotion('ann')!;
      nearest = Math.min(nearest, Math.hypot(me.x - x, me.z - z));
      const yaw = Math.atan2(-(x - me.x), -(z - me.z));
      const cmd = { moveX: 0, moveY: 1, yaw, pitch: 0, buttons: 0 };
      sim.applyInput('ann', { ...cmd, seq: ++seq, tick: sim.tick + 1 });
      sim.tickOnce();
    }
    return nearest;
  };
  /** Stands still: moving would break off what they are doing. */
  const wait = (sim: Sim, ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      const cmd = { moveX: 0, moveY: 0, yaw: 0, pitch: 0, buttons: 0 };
      sim.applyInput('ann', { ...cmd, seq: ++seq, tick: sim.tick + 1 });
      sim.tickOnce();
    }
  };
  const inside = (x: number, z: number) =>
    Math.hypot((x - bounds.x) / bounds.rx, (z - bounds.z) / bounds.rz) < 1;

  it('names what can be searched to whoever walks by on the trail', () => {
    const containers = containerSites(world.pois, gameContent());
    const targets = new InteractionTargets({
      nodes: [],
      content: gameContent(),
      nodeDefs: [],
      containers,
      containerDefs: gameContent().all(ContainerType),
    });
    const look = {
      depleted: new Set<number>(),
      mainHand: undefined,
      items: [],
      item: () => undefined,
      containerCount: containers.length,
    };
    const named = new Map<string, number>();
    // Up the trail, and back down it.
    const way = [...TRAIL_LINE, ...[...TRAIL_LINE].reverse()];
    for (let i = 1; i < way.length; i++) {
      const [a, b] = [way[i - 1]!, way[i]!];
      const long = Math.hypot(b.x - a.x, b.z - a.z);
      const yaw = Math.atan2(a.x - b.x, a.z - b.z);
      for (let d = 0; d < long; d += 0.1) {
        const at = { x: a.x + ((b.x - a.x) * d) / long, z: a.z + ((b.z - a.z) * d) / long, yaw };
        for (const c of containers) {
          const others = containers.filter((o) => o !== c).map((o) => o.id);
          if (targets.notice({ ...look, ...at, searched: new Set(others) }))
            named.set(`${c.id}`, (named.get(`${c.id}`) ?? 0) + 0.1);
        }
      }
    }
    // Walking takes a second or more over 2.5 m.
    const here = containers.filter((c) => inside(c.x, c.z));
    expect(here).toHaveLength(place.sites.length);
    for (const c of here) expect(named.get(`${c.id}`) ?? 0, c.container).toBeGreaterThan(2.5);
    // Behind them, or once searched, it says nothing.
    const c = here[0]!;
    const by = { ...look, x: c.x, z: c.z + 3, yaw: 0 };
    expect(targets.notice(by)).toBeTruthy();
    expect(targets.notice({ ...by, yaw: Math.PI })).toBeNull();
    expect(targets.notice({ ...by, searched: new Set([c.id]) })).toBeNull();
  });

  it('stops the player at the fire, a trunk and a wall of the wood, from every side', () => {
    const sim = start();
    const trunk = place.posts.find(([x, z, , h]) => h > TRUNK && Math.hypot(x, z) < 20)!;
    const round = [[0, 0, 0.9], trunk] as const;
    for (const [x, z, r] of round)
      for (let a = 0; a < 6; a += 1.05) {
        put(sim, x + (r + 1.6) * Math.cos(a), z + (r + 1.6) * Math.sin(a));
        expect(walk(sim, x, z, 30)).toBeGreaterThan(r + 0.1);
      }
    for (const [x, z, , w, d] of place.boxes.slice(0, 4)) {
      put(sim, x + Math.hypot(w, d) + 1, z);
      expect(walk(sim, x, z, 60)).toBeGreaterThan(Math.min(w, d) + 0.1);
    }
    sim.dispose();
  }, 30_000);

  /** The fire's own logs: where, which way they lie and how long they are. */
  const LOGS = [
    { x: -2.5, z: 0.3, yaw: 1.45, top: 0.35 },
    { x: -0.7, z: -2.5, yaw: 0.35, top: 0.38 },
  ] as const;
  const high = (sim: Sim) => {
    const me = sim.getPlayerMotion('ann')!;
    return me.y - sampleHeightmap(world.heightmap, me.x, me.z);
  };

  it('lets them walk and run over the logs by the fire, their feet on top', () => {
    const sim = start();
    for (const { x, z, yaw, top } of LOGS)
      for (const way of [1, -1])
        for (const buttons of [0, INPUT_BUTTON.SPRINT]) {
          const [ux, uz] = [Math.sin(yaw) * way, Math.cos(yaw) * way];
          put(sim, x - 2.2 * ux, z - 2.2 * uz);
          let [most, jolt, last] = [0, 0, 0];
          for (let i = 0; i < 24; i++) {
            const cmd = { moveX: 0, moveY: 1, yaw: Math.atan2(-ux, -uz), pitch: 0, buttons };
            sim.applyInput('ann', { ...cmd, seq: ++seq, tick: sim.tick + 1 });
            sim.tickOnce();
            jolt = Math.max(jolt, high(sim) - last);
            last = high(sim);
            most = Math.max(most, last);
          }
          const me = sim.getPlayerMotion('ann')!;
          expect((me.x - x) * ux + (me.z - z) * uz, `log at ${x}, ${z}`).toBeGreaterThan(0.6);
          expect(most).toBeGreaterThan(top);
          expect(jolt).toBeLessThan(0.4);
        }
    sim.dispose();
  }, 30_000);

  it('gets them onto a crate with a jump', () => {
    const sim = start();
    const crate = place.sites[0]!.parts[0]!;
    let on = 0;
    for (let a = 0; a < 6.2; a += 0.785) {
      put(sim, crate.x + 1.5 * Math.cos(a), crate.z + 1.5 * Math.sin(a));
      const yaw = Math.atan2(Math.cos(a), Math.sin(a));
      let stood = false;
      for (let i = 0; i < 24; i++) {
        const me = sim.getPlayerMotion('ann')!;
        const there = Math.hypot(me.x - crate.x, me.z - crate.z) < 0.25;
        const buttons = i < 6 ? INPUT_BUTTON.JUMP : 0;
        const cmd = { moveX: 0, moveY: there ? 0 : 1, yaw, pitch: 0, buttons };
        sim.applyInput('ann', { ...cmd, seq: ++seq, tick: sim.tick + 1 });
        sim.tickOnce();
        stood = high(sim) > 0.4;
      }
      if (stood) on++;
    }
    expect(on).toBeGreaterThanOrEqual(6);
    sim.dispose();
  }, 30_000);

  it('never holds anyone fast: wherever they walk into the camp’s things, there is a way on', () => {
    const sim = start();
    const fast: string[] = [];
    let begun = 0;
    const tall = new Set(
      place.models!.flatMap((pieces, m) =>
        pieces.flat().some((v, i) => i % 3 === 1 && v > 1.2) ? [m] : [],
      ),
    );
    /** Whether half a second of walking some way or other gets them off. */
    const free = () => {
      const from = sim.getPlayerMotion('ann')!;
      let most = 0;
      for (let b = 0; b < 6.2 && most < 0.9; b += 0.393) {
        sim.setPlayerMotion('ann', from);
        walk(sim, from.x + 50 * Math.cos(b), from.z + 50 * Math.sin(b), TPS / 2);
        const me = sim.getPlayerMotion('ann')!;
        most = Math.hypot(me.x - from.x, me.z - from.z);
      }
      sim.setPlayerMotion('ann', from);
      return most > 0.9;
    };
    for (let side = 0; side < 16; side++)
      for (let off = -8; off <= 8; off += 2) {
        const a = (side * Math.PI) / 8;
        const [ux, uz] = [Math.cos(a), Math.sin(a)];
        put(sim, -ux * 13 - uz * off, -uz * 13 + ux * off);
        // Put down inside a tent or a chair: nobody gets in there on foot.
        const me = sim.getPlayerMotion('ann')!;
        const inIt = ([m, x, z]: readonly number[]) =>
          Math.hypot(x! - me.x, z! - me.z) < (tall.has(m!) ? 3 : 0.9);
        if (place.placed!.some(inIt)) continue;
        begun++;
        walk(sim, ux * 99 - uz * off, uz * 99 + ux * off, 7 * TPS);
        const { x, z } = sim.getPlayerMotion('ann')!;
        if (!free()) fast.push(`${x.toFixed(2)}, ${z.toFixed(2)}`);
      }
    expect(begun).toBeGreaterThan(80);
    expect(fast).toEqual([]);
    sim.dispose();
  }, 60_000);

  it('sends a Hollowed round a tent and over the logs to whoever it hears', () => {
    const tent = place.placed![0]!;
    const [side, log] = [tent[3] + Math.PI / 2, LOGS[1]];
    for (const [x, z, a, d] of [
      [tent[1], tent[2], side, 3.5],
      [log.x, log.z, log.yaw, 3],
    ] as const) {
      const sim = start({ campfireOn: false });
      const [ux, uz] = [Math.sin(a), Math.cos(a)];
      put(sim, x + d * ux, z + d * uz);
      const eid = sim.spawnEnemy('enemy.hollowed', { x: x - d * ux, z: z - d * uz }, a);
      let near = Infinity;
      for (let i = 0; i < 16 * TPS && near > 1.8; i++) {
        put(sim, x + d * ux, z + d * uz);
        const cmd = { moveX: 0, moveY: 1, yaw: 0, pitch: 0, buttons: INPUT_BUTTON.SPRINT };
        sim.applyInput('ann', { ...cmd, seq: ++seq, tick: sim.tick + 1 });
        sim.tickOnce();
        const t = sim.snapshot().entities[eid]?.transform;
        const me = sim.getPlayerMotion('ann')!;
        if (t) near = Math.min(near, Math.hypot(t.x - me.x, t.z - me.z));
      }
      expect(near, `past ${x}, ${z}`).toBeLessThan(1.8);
      sim.dispose();
    }
  }, 30_000);

  it('has no way out, whichever way the player goes', () => {
    const sim = start();
    for (let a = 0; a < 6.28; a += 0.21) {
      const [ux, uz] = [Math.cos(a), Math.sin(a)];
      put(sim, bounds.x + ux * (bounds.rx - 4), bounds.z + uz * (bounds.rz - 4));
      walk(sim, bounds.x + ux * 200, bounds.z + uz * 200, 90);
      const me = sim.getPlayerMotion('ann')!;
      const k = Math.hypot((me.x - bounds.x) / bounds.rx, (me.z - bounds.z) / bounds.rz);
      expect(k, `towards ${a.toFixed(2)}`).toBeLessThan(1.04);
    }
    sim.dispose();
  }, 60_000);

  it('lets the player search every container and gather from every node', () => {
    const sim = start();
    const finds = containerSites(world.pois, gameContent()).filter((c) => inside(c.x, c.z));
    const nodes = world.resourceNodes.filter((n) => inside(n.x, n.z));
    for (const [kind, all] of [
      ['CONTAINER', finds],
      ['RESOURCE_NODE', nodes],
    ] as const)
      for (const { id, x, z } of all) {
        let ok = false;
        for (let a = 0; a < 6 && !ok; a += 0.8) {
          put(sim, x + 2.5 * Math.cos(a), z + 2.5 * Math.sin(a));
          walk(sim, x, z, 25);
          wait(sim, 10);
          const got = sim.handleIntent('ann', { type: 'BEGIN_INTERACTION', target: { kind, id } })!;
          // Fallen hardwood takes an axe: that it is asked for says the player is within reach.
          ok = got.ok || got.reason === 'TOOL_REQUIRED';
          wait(sim, 3 * TPS);
        }
        expect(ok, `${kind} at ${x}, ${z}`).toBe(true);
      }
    expect(sim.containerSync()).toMatchObject({ searched: finds.map((c) => c.id) });
    sim.dispose();
  }, 60_000);

  it('sends a Hollowed round the trunks between it and the player', () => {
    const trunks = place.posts.filter(
      ([x, z, r, h]) => h > TRUNK && r > 0.4 && inside(x, z) && Math.hypot(x, z) > 12,
    );
    let round = 0;
    for (const [x, z, r] of trunks.slice(0, 5)) {
      const sim = start({ campfireOn: false });
      put(sim, x, z + 5);
      const eid = sim.spawnEnemy('enemy.hollowed', { x, z: z - 4 }, Math.PI);
      let aside = 0;
      for (let i = 0; i < 14 * TPS; i++) {
        // Running on the spot: heard, wherever the trunk hides them.
        put(sim, x, z + 5);
        const cmd = { moveX: 0, moveY: 1, yaw: 0, pitch: 0, buttons: INPUT_BUTTON.SPRINT };
        sim.applyInput('ann', { ...cmd, seq: ++seq, tick: sim.tick + 1 });
        sim.tickOnce();
        const t = sim.snapshot().entities[eid]?.transform;
        if (!t) break;
        const d = Math.hypot(t.x - x, t.z - z);
        expect(d).toBeGreaterThan(r);
        aside = Math.max(aside, Math.abs(t.z - z) < 0.6 ? Math.abs(t.x - x) : 0);
        if (t.z > z + r + 0.5 && aside > r) {
          round++;
          break;
        }
      }
      sim.dispose();
    }
    expect(round).toBeGreaterThanOrEqual(3);
  }, 60_000);

  it('brings the night’s wave out of the wood, inside the edge, to camp', () => {
    // With the fire out: a lit one keeps them off, which is the fire's own rule to test.
    const sim = start({ campfireOn: false, enemySpawns: true, nightWavesOn: true });
    const me = sim.playerEntity('ann')!;
    put(sim, 0, 2);
    for (let i = 0; i < 4; i++) sim.mark!.add(me, 'LEFT_ALIVE', { enemyId: 'enemy.hollowed' });
    sim.skipToPhase('NIGHT');
    sim.events.drain();
    const from = new Map<number, number>();
    const nearest = new Map<number, number>();
    for (let i = 0; i < 90 * TPS; i++) {
      put(sim, 0, 2);
      sim.tickOnce();
      if (i % 10) continue;
      const { entities } = sim.snapshot();
      for (const eid of sim.waves!.members()) {
        const t = entities[eid]?.transform;
        if (!t) continue;
        if (!from.has(eid)) from.set(eid, Math.hypot(t.x, t.z));
        const slack = Math.hypot((t.x - bounds.x) / bounds.rx, (t.z - bounds.z) / bounds.rz);
        expect(slack).toBeLessThan(1.03);
        nearest.set(eid, Math.min(nearest.get(eid) ?? 99, Math.hypot(t.x, t.z)));
      }
    }
    expect(from.size).toBeGreaterThanOrEqual(2);
    const came = [...nearest].filter(([, d]) => d < 14);
    expect(came.length).toBeGreaterThan(from.size / 2);
    sim.dispose();
  }, 60_000);
});
