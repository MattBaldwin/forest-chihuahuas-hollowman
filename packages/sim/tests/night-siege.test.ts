import { CampfireType, EnemyType, loadGameContent, worldContent } from '@fch/content';
import { generateWorld, type WorldData } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/**
 * The night's wave before a burning camp fire (#394): from the dark to the edge of the light, round
 * it, in as it burns down, at whoever steps out of it; never into its safe zone (#52), and never
 * standing about on the way. For every kind of enemy that walks and fears fire.
 */

const CONTENT = loadGameContent();
const FIRE = CONTENT.require(CampfireType, 'campfire.camp');
const TPS = 20;
const WALKERS = CONTENT.all(EnemyType).filter((e) => e.fearsFire && !e.flight);
const HUNTERS = WALKERS.filter((e) => e.ai.temperament === 'HUNTER');
/** Nobody stands within half a metre of one spot for longer than this, seconds. */
const STANDS = 4;
/** From the furthest a wave may start to the edge of the light, seconds after it appeared. */
const ARRIVES = 60;
/** All are at the edge by now, seconds into the night: a fire that dies begins to. */
const BURNS = 40;
/** How near somebody comes to a player standing on the edge of the light, metres: one that shuns light
 * as well stays further out. */
const NEAR_THE_EDGE = 8;

interface Member {
  born: number;
  from: { x: number; z: number; t: number };
  stood: number;
  stoodAt: string;
  arrived: number | null;
  /** Distance from the fire, most recent and least. */
  far: number;
  least: number;
}

/** A night with four of `kind` angered, the fire as `fire(t)` has it, and the player at `at(t)`. */
function siege(
  kind: string,
  seconds: number,
  fire: (t: number) => number,
  at: (t: number) => { x: number; z: number },
  world?: WorldData,
  seed = 'siege',
  yaw = Math.PI,
) {
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    ...(world ? { world } : { staticWorld: FLAT_GROUND }),
    campfireOn: true,
    nightWavesOn: true,
    enemySpawns: true,
    config: {
      light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } },
      combat: { playerHealthMax: 1e5 },
    },
  });
  const camp = { x: sim.campfire!.state().x, z: sim.campfire!.state().z };
  sim.addPlayer('ann', { displayName: 'Ann' });
  const ann = sim.playerEntity('ann')!;
  for (let i = 0; i < 4; i++) sim.mark!.add(ann, 'LEFT_ALIVE', { enemyId: kind });
  sim.skipToPhase('NIGHT');
  const members = new Map<number, Member>();
  let trespass = 0;
  let mostStriking = 0;
  let struck = 0;
  /** The nearest any came to the player, metres. */
  let near = Infinity;
  const trail: number[] = [];
  for (let t = 0; t < seconds * TPS; t++) {
    const s = t / TPS;
    const fuel = fire(s);
    if (fuel > 0) sim.campfire!.setFuel(fuel * sim.campfire!.state().fuelMax);
    else sim.campfire!.setLit(false);
    const to = at(s);
    const m = sim.getPlayerMotion('ann')!;
    if (Math.hypot(m.x - camp.x - to.x, m.z - camp.z - to.z) > 0.3)
      sim.setPlayerMotion('ann', { ...m, x: camp.x + to.x, z: camp.z + to.z, vx: 0, vz: 0 });
    sim.applyInput('ann', {
      seq: t + 1,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw,
      pitch: 0,
      buttons: 0,
    });
    sim.tickOnce();
    for (const e of sim.events.drain())
      if (e.type === 'ENTITY_DAMAGED' && e.entityId === ann) struck++;
    // Five looks a second are plenty.
    if (t % 4 !== 0) continue;
    const zone = sim.campfire!.zone();
    const all = sim.snapshot().entities;
    let striking = 0;
    for (const eid of sim.waves!.members()) {
      const p = all[eid]!.transform!;
      const ai = sim.getAi(eid)!;
      const action = all[eid]!.combat?.action ?? 'NONE';
      const def = CONTENT.require(EnemyType, ai.enemyId);
      const d = Math.hypot(p.x - camp.x, p.z - camp.z);
      let w = members.get(eid);
      if (!w) {
        w = {
          born: s,
          from: { x: p.x, z: p.z, t: s },
          stood: 0,
          stoodAt: '',
          arrived: null,
          far: d,
          least: d,
        };
        members.set(eid, w);
      }
      // Looked at, dazzled or in a fight, it may well stand still.
      const held =
        ai.watched || ai.state === 'STUNNED' || ai.state === 'ATTACK' || action !== 'NONE';
      if (held || Math.hypot(p.x - w.from.x, p.z - w.from.z) > 0.5)
        w.from = { x: p.x, z: p.z, t: s };
      else if (s - w.from.t > w.stood) {
        w.stood = s - w.from.t;
        w.stoodAt = `${ai.enemyId} ${ai.state} ${d.toFixed(1)} m out at ${s.toFixed(1)} s`;
      }
      if (action === 'LIGHT_ATTACK' || action === 'HEAVY_ATTACK') striking++;
      if (zone && d < zone.radius + def.body.radius - 0.05) trespass++;
      if (w.arrived === null && d < 14) w.arrived = s - w.born;
      near = Math.min(near, Math.hypot(p.x - camp.x - to.x, p.z - camp.z - to.z));
      w.far = d;
      w.least = Math.min(w.least, d);
    }
    mostStriking = Math.max(mostStriking, striking);
    if (t % TPS === 0 && members.size)
      trail.push([...members.values()].reduce((n, w) => n + w.far, 0) / members.size);
  }
  const list = [...members.values()];
  const worst = list.reduce((a, b) => (b.stood > a.stood ? b : a), list[0]!);
  return { sim, members: list, worst, trespass, mostStriking, struck, near, trail };
}

const FULL = () => 1;
const OUT = () => 0;
/** The sweep over the fuel goes in steps of this much. */
const STEP = 25;
const BY_THE_FIRE = () => ({ x: 0, z: 2 });

/** What every one of these nights has to hold. */
function holds(r: ReturnType<typeof siege>) {
  expect(r.members.length).toBeGreaterThan(3);
  expect(r.worst.stood, r.worst.stoodAt).toBeLessThanOrEqual(STANDS);
  expect(r.trespass).toBe(0);
}

describe('the night’s wave and the camp fire (#394)', () => {
  it.each(WALKERS.map((e) => e.id))(
    '%s: a full fire: to the edge of the light, and round it',
    (kind) => {
      const r = siege(kind, 70, FULL, BY_THE_FIRE);
      holds(r);
      for (const w of r.members) {
        expect(w.arrived).not.toBeNull();
        expect(w.arrived).toBeLessThan(ARRIVES);
        expect(w.far).toBeLessThan(18);
      }
      expect(r.struck).toBe(0);
    },
  );

  it.each(WALKERS.map((e) => e.id))('%s: a dying fire: in as the light shrinks', (kind) => {
    // An even burn from the fuel where the light begins to shrink down to the embers.
    const r = siege(
      kind,
      BURNS + 40,
      (s) => (s < BURNS ? 0.5 : Math.max(0.02, 0.5 - (s - BURNS) / 80)),
      BY_THE_FIRE,
    );
    holds(r);
    const full = r.sim.campfire!.state().fullRadius;
    expect(r.sim.campfire!.state().radius).toBeLessThan(full * 0.5);
    if (WALKERS.find((e) => e.id === kind)!.ai.movesOnlyWhenUnseen) return;
    expect(r.trail.at(-1)!).toBeLessThan(r.trail[BURNS - 2]! - 2);
  });

  it.each(HUNTERS.flatMap((e) => [1, 0.25, 0.07].map((share) => [e.id, share] as const)))(
    '%s, %f of the fuel: nobody inside the safe ground is struck, up to its very edge',
    (kind, share) => {
      let edge = 8;
      const r = siege(
        kind,
        45,
        () => share,
        () => ({ x: 0, z: edge }),
        undefined,
        'edge',
      );
      // Again from where they wait, now that the edge is known.
      edge = r.sim.campfire!.zone()!.radius - 0.05;
      const { sim } = r;
      const ann = sim.playerEntity('ann')!;
      sim.events.drain();
      const near = { least: Infinity };
      let blows = 0;
      for (let t = 0; t < 20 * TPS; t++) {
        sim.campfire!.setFuel(share * sim.campfire!.state().fuelMax);
        const m = sim.getPlayerMotion('ann')!;
        sim.setPlayerMotion('ann', { ...m, x: 0, z: edge, vx: 0, vz: 0 });
        sim.tickOnce();
        for (const e of sim.events.drain())
          if (e.type === 'ENTITY_DAMAGED' && e.entityId === ann) blows++;
        for (const eid of sim.waves!.members()) {
          const p = sim.snapshot().entities[eid]!.transform!;
          near.least = Math.min(near.least, Math.hypot(p.x, p.z - edge));
        }
      }
      expect(blows).toBe(0);
      // Or nobody was there to strike.
      expect(near.least).toBeLessThan(NEAR_THE_EDGE);
    },
  );

  // Both ways into it: standing there all along, and stepping in from under a blow already begun.
  // One band of fuel levels per case (BANDS of them, each on its own siege), so a slow machine runs
  // each in time; the blows begun are counted over all bands, in the last case.
  const BANDS = 3;
  const begunBy = new Map<string, number>();
  it.each(
    WALKERS.flatMap((e) =>
      Array.from({ length: BANDS }, (_, band) => [e.id, e.ai.movesOnlyWhenUnseen, band] as const),
    ),
  )(
    '%s: nobody in the safe ground is struck at any fuel level, by a blow already begun either (shy %s, band %i)',
    (kind, shy, band) => {
      const { sim } = siege(
        kind,
        45,
        () => FIRE.fullAtShare,
        BY_THE_FIRE,
        undefined,
        'edge',
        shy ? 0 : Math.PI,
      );
      const ann = sim.playerEntity('ann')!;
      const camp = { x: sim.campfire!.state().x, z: sim.campfire!.state().z };
      const members = () => sim.waves!.members();
      const struckAt = new Set<number>();
      let begun = 0;
      /** One tick with the player `out` metres outside the safe ground's edge; how often she is struck. */
      const tick = (fuel: number, out: number) => {
        sim.campfire!.setFuel(fuel);
        const m = sim.getPlayerMotion('ann')!;
        const z = camp.z + sim.campfire!.zone()!.radius + out;
        sim.setPlayerMotion('ann', { ...m, x: camp.x, z, vx: 0, vz: 0 });
        sim.tickOnce();
        return sim.events.drain().filter((e) => e.type === 'ENTITY_DAMAGED' && e.entityId === ann)
          .length;
      };
      const winding = () =>
        members().some((e) => /ATTACK/.test(sim.snapshot().entities[e]!.combat?.action ?? ''));
      const most = FIRE.fullAtShare * sim.campfire!.state().fuelMax;
      const levels: number[] = [];
      for (let fuel = most + STEP; fuel > 0; fuel -= STEP) levels.push(fuel);
      const size = Math.ceil(levels.length / BANDS);
      for (const fuel of levels.slice(band * size, (band + 1) * size)) {
        // Out in the dark until somebody swings, then in.
        for (let t = 0; t < 6 * TPS && !winding(); t++) tick(fuel, 0.8);
        if (winding()) begun++;
        for (let t = 0; t < 2 * TPS; t++) if (tick(fuel, -0.05) > 0) struckAt.add(fuel);
      }
      expect([...struckAt], 'fuel levels').toEqual([]);
      begunBy.set(kind, (begunBy.get(kind) ?? 0) + begun);
    },
  );

  it.each(WALKERS.map((e) => [e.id, e.ai.movesOnlyWhenUnseen] as const))(
    '%s: over all its bands, blows were begun at him by the light (shy %s)',
    (kind, shy) => {
      // (One that moves only unseen seldom gets to swing at somebody so near the light.)
      if (!shy) expect(begunBy.get(kind) ?? 0, 'blows begun').toBeGreaterThan(5);
    },
  );

  it('a blow at somebody outside the safe ground spares whoever stands beside them in it', () => {
    const { sim } = siege('enemy.hollowed', 45, FULL, BY_THE_FIRE, undefined, 'edge');
    const ann = sim.playerEntity('ann')!;
    sim.addPlayer('bob', { displayName: 'Bob' });
    const bob = sim.playerEntity('bob')!;
    const { x, z } = sim.campfire!.state();
    const struck = new Map([
      [ann, 0],
      [bob, 0],
    ]);
    sim.events.drain();
    for (let t = 0; t < 30 * TPS; t++) {
      sim.campfire!.setFuel(sim.campfire!.state().fuelMax);
      const edge = z + sim.campfire!.zone()!.radius;
      for (const [who, dx, out] of [
        ['ann', 0, 0.4],
        ['bob', 0.5, -0.05],
      ] as const) {
        const m = sim.getPlayerMotion(who)!;
        sim.setPlayerMotion(who, { ...m, x: x + dx, z: edge + out, vx: 0, vz: 0 });
      }
      sim.tickOnce();
      for (const e of sim.events.drain())
        if (e.type === 'ENTITY_DAMAGED') struck.set(e.entityId, (struck.get(e.entityId) ?? 0) + 1);
    }
    expect(struck.get(ann)).toBeGreaterThan(5);
    expect(struck.get(bob)).toBe(0);
  });

  it.each(
    HUNTERS.filter((e) => !e.ai.movesOnlyWhenUnseen).flatMap((e) =>
      [0.02, 0.05, 0.08].map((share) => [e.id, share] as const),
    ),
  )('%s: nearly out (%f): they go on round it, an arm’s length from the player', (kind, share) => {
    const r = siege(kind, 65, () => share, BY_THE_FIRE);
    holds(r);
    expect(r.struck).toBe(0);
    expect(r.near).toBeLessThan(3);
  });

  it.each(WALKERS.map((e) => e.id))('%s: no fire: into camp', (kind) => {
    const r = siege(kind, 60, OUT, () => ({ x: 0, z: 40 }));
    expect(r.members.length).toBeGreaterThan(3);
    expect(Math.min(...r.members.map((w) => w.least))).toBeLessThan(7);
  });

  it.each(HUNTERS.map((e) => e.id))(
    '%s: go for whoever steps out of the light, two at once',
    (kind) => {
      const r = siege(kind, 80, FULL, (s) => ({
        // Walks out of the light at two metres a second, on past those waiting there.
        x: 0,
        z: Math.min(24, 3 + Math.max(0, s - 50) * 2),
      }));
      holds(r);
      // One that moves only unseen comes up behind them, as near as the camera sees, and waits there.
      if (CONTENT.require(EnemyType, kind).ai.movesOnlyWhenUnseen) expect(r.near).toBeLessThan(7);
      else expect(r.struck).toBeGreaterThan(0);
      expect(r.mostStriking).toBeLessThanOrEqual(2);
    },
  );

  it.each([0, Math.PI / 2, Math.PI, -Math.PI / 2])(
    'they gather where the one by the fire looks (%f): somebody comes through the middle of it',
    (yaw) => {
      const r = siege('enemy.hollowed', 50, FULL, BY_THE_FIRE, undefined, 'looks', yaw);
      const { sim } = r;
      let since = 0;
      let longest = 0;
      for (let t = 0; t < 60 * TPS; t++) {
        sim.campfire!.setFuel(sim.campfire!.state().fuelMax);
        sim.tickOnce();
        if (t % TPS !== 0) continue;
        const all = sim.snapshot().entities;
        const me = all[sim.playerEntity('ann')!]!.transform!;
        // From where the camera stands, a phone held upright: 16° either side.
        const [cx, cz] = [me.x + Math.sin(yaw) * 3.5, me.z + Math.cos(yaw) * 3.5];
        const seen = sim.waves!.members().some((eid) => {
          const p = all[eid]!.transform!;
          const off = Math.atan2(-(p.x - cx), -(p.z - cz)) - yaw;
          return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.28;
        });
        since = seen ? 0 : since + 1;
        longest = Math.max(longest, since);
      }
      expect(longest).toBeLessThanOrEqual(20);
    },
  );

  it.each(['stays out', 'is fed on its embers'])(
    'the fire burns out and %s: a breath without a blow, and then one of them at a time',
    (how) => {
      const sim = createSim({
        seed: 'breath',
        mode: 'SINGLE_PLAYER',
        content: CONTENT,
        staticWorld: FLAT_GROUND,
        campfireOn: true,
        nightWavesOn: true,
        enemySpawns: true,
        config: {
          light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } },
          combat: { playerHealthMax: 1e5 },
        },
      });
      const ann = sim.addPlayer('ann', { displayName: 'Ann' });
      for (let i = 0; i < 4; i++) sim.mark!.add(ann, 'LEFT_ALIVE', { enemyId: 'enemy.hollowed' });
      sim.skipToPhase('NIGHT');
      sim.campfire!.setFuel(60);
      let out: number | null = null;
      let most = 0;
      let nearest = Infinity;
      const blows: number[] = [];
      for (let t = 0; t < 110 * TPS; t++) {
        sim.tickOnce();
        const events = sim.events.drain();
        if (events.some((e) => e.type === 'CAMPFIRE' && e.reason === 'WENT_OUT')) out ??= t;
        const since = out === null ? -1 : (t - out) / TPS;
        if (how !== 'stays out' && since === 10) {
          sim.giveItem('ann', 'item.wood', 1);
          sim.handleIntent('ann', { type: 'ADD_FUEL', itemId: 'item.wood' });
        }
        for (const e of events)
          if (e.type === 'ENTITY_DAMAGED' && e.entityId === ann) blows.push(since);
        if (since < 0) continue;
        const all = sim.snapshot().entities;
        const me = all[ann]!.transform!;
        let striking = 0;
        for (const eid of sim.waves!.members()) {
          const { transform: p, combat } = all[eid]!;
          if (since < FIRE.breathSeconds)
            nearest = Math.min(nearest, Math.hypot(p!.x - me.x, p!.z - me.z));
          if (combat && !['NONE', 'STAGGER', 'DEFEATED'].includes(combat.action)) striking++;
        }
        if (since < FIRE.breathSeconds + FIRE.aloneSeconds) most = Math.max(most, striking);
      }
      expect(out).not.toBeNull();
      // They close in and circle, and hold their blows;
      expect(nearest).toBeLessThan(3);
      expect(blows.filter((s) => s < FIRE.breathSeconds)).toEqual([]);
      if (how === 'stays out') {
        expect(blows[0]).toBeLessThan(FIRE.breathSeconds + 4);
        expect(most).toBe(1);
      } else expect(blows).toEqual([]);
    },
  );

  it.each(HUNTERS.filter((e) => !e.ai.movesOnlyWhenUnseen))(
    '$id, struck from inside the light of a dying fire, gives ground instead of standing there',
    ({ id, body }) => {
      const r = siege(id, 45, () => 0.12, BY_THE_FIRE);
      const { sim } = r;
      const edge = sim.campfire!.zone()!.radius + body.radius;
      const fire = sim.campfire!.state();
      const out = (eid: number) => {
        const p = sim.snapshot().entities[eid]!.transform!;
        return Math.hypot(p.x - fire.x, p.z - fire.z) - edge;
      };
      // The one nearest the edge. (#486: it was one within 1 m; Rattlers, held off by the player's
      // beam no more, now all wait out at their row, up to `WAITS_OUT` past the edge.)
      const eid = [...sim.waves!.members()].sort((a, z) => out(a) - out(z))[0]!;
      expect(eid, id).toBeDefined();
      expect(out(eid), id).toBeLessThan(2);
      const ann = sim.playerEntity('ann')!;
      sim.events.emit({
        type: 'ENTITY_DAMAGED',
        tick: sim.tick,
        entityId: eid,
        sourceId: ann,
        amount: 1,
      } as never);
      let most = 0;
      let again = Infinity;
      for (let t = 1; t <= 24 * TPS; t++) {
        const fuel = 0.12 * fire.fuelMax;
        sim.campfire!.setFuel(fuel);
        sim.tickOnce();
        const d = out(eid);
        if (t <= 3 * TPS) most = Math.max(most, d);
        if (t > 8 * TPS) again = Math.min(again, d);
      }
      expect(most, id).toBeGreaterThan(1.3);
      // And comes back to the edge, wherever along it the row has drifted meanwhile.
      expect(again, id).toBeLessThan(1);
    },
  );

  it.each(['one', 'two', 'three'])(
    'in a generated world (%s)',
    (seed) => {
      const world = generateWorld({ seed, ...worldContent(CONTENT) });
      for (const kind of WALKERS.map((e) => e.id)) {
        const r = siege(kind, 90, FULL, BY_THE_FIRE, world, seed);
        holds(r);
        expect(
          r.members.filter((w) => w.arrived !== null && w.arrived < ARRIVES).length,
        ).toBeGreaterThan(r.members.length / 2);
      }
    },
    120_000,
  );
});
