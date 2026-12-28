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

/** The fire's safe ground at `share` of its fuel: its edge, metres from the fire, once grown. */
function edgeAt(share: number): number {
  const sim = createSim({
    seed: 'edge',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    campfireOn: true,
  });
  for (let t = 0; t < 10 * TPS; t++) {
    sim.campfire!.setFuel(share * sim.campfire!.state().fuelMax);
    sim.tickOnce();
  }
  const radius = sim.campfire!.zone()!.radius;
  sim.dispose();
  return radius;
}

const FULL = () => 1;
const OUT = () => 0;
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
      // They gather while the player waits just inside the light, wherever its edge is at this
      // fuel (a spot outside it would be fair game, #394).
      let edge = edgeAt(share) - 0.05;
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

  it('a blow begun while the player stood outside may land as they step in; none begins once they are in', () => {
    const share = 0.25;
    const inside = edgeAt(share) - 0.05;
    let landedAfter = 0;
    for (const kind of HUNTERS.map((e) => e.id)) {
      // They gather on a player waiting just outside the light, and strike.
      const r = siege(
        kind,
        45,
        () => share,
        () => ({ x: 0, z: inside + 0.7 }),
        undefined,
        'edge',
      );
      const { sim } = r;
      const ann = sim.playerEntity('ann')!;
      const attacking = (eid: number) => {
        const action = sim.snapshot().entities[eid]?.combat?.action ?? 'NONE';
        return action === 'LIGHT_ATTACK' || action === 'HEAVY_ATTACK';
      };
      const was = new Map(sim.waves!.members().map((eid) => [eid, attacking(eid)]));
      sim.events.drain();
      let begun = 0;
      for (let t = 0; t < 10 * TPS; t++) {
        sim.campfire!.setFuel(share * sim.campfire!.state().fuelMax);
        const m = sim.getPlayerMotion('ann')!;
        sim.setPlayerMotion('ann', { ...m, x: 0, z: inside, vx: 0, vz: 0 });
        sim.tickOnce();
        for (const e of sim.events.drain())
          if (e.type === 'ENTITY_DAMAGED' && e.entityId === ann) landedAfter++;
        for (const eid of sim.waves!.members()) {
          const now = attacking(eid);
          if (now && !was.get(eid)) begun++;
          was.set(eid, now);
        }
      }
      expect(begun, kind).toBe(0);
    }
    // The exception is there to be seen: some blow under way at the step in still lands.
    expect(landedAfter).toBeGreaterThan(0);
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
      const eid = sim.waves!.members().find((m) => out(m) < 1)!;
      expect(eid, id).toBeDefined();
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
