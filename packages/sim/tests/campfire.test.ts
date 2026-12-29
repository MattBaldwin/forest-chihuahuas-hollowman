import {
  CampfireType,
  EnemyType,
  ItemType,
  LightType,
  RecipeType,
  SessionPresetType,
  loadGameContent,
} from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { radiusForFuel, safeRadiusFor } from '../src/camp/campfire';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';

/**
 * The camp fire (#52), the real content: fuel that burns down, a light radius that follows it, a
 * safe zone nothing that fears fire enters, and feeding and relighting decided by the sim. The
 * fire stands at the camp's centre (0, 0) on flat ground.
 */

const CONTENT = loadGameContent();
const FIRE = CONTENT.all(CampfireType)[0]!;
const TIER = FIRE.tiers[0]!;
/** The fire's own light (#32): the safe zone is where it is bright. */
const INTENSITY = CONTENT.require(LightType, FIRE.light).intensity;
const WOOD = CONTENT.require(ItemType, 'item.wood').fire!.fuelSeconds!;
const TPS = 20;
const STASH = { x: -2.6, z: 2.4 };

const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const dist = (a: { x: number; z: number }, b: { x: number; z: number } = { x: 0, z: 0 }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

interface Scene {
  sim: Sim;
  /** Players' yaws, by id (default π: facing +Z). */
  look: Record<string, number>;
  run(ticks: number, each?: () => void): SimEvent[];
  /** Run until `done` says so (or `max` ticks), calling `each` before every tick; the events. */
  until(done: (events: readonly SimEvent[]) => boolean, max: number, each?: () => void): SimEvent[];
  place(id: string, at: { x: number; z: number }): void;
  pos(eid: number): { x: number; y: number; z: number };
  count(id: string, itemId: string): number;
  /** The fire's keep-out for a body of `radius` now, metres (0: none). */
  keepOut(radius: number): number;
}

function scene(
  o: {
    players?: Record<string, { x: number; z: number }>;
    on?: boolean;
    night?: boolean;
    stash?: Record<string, number>;
    content?: ReturnType<typeof loadGameContent>;
    /** Single player runs its own day/night pace (the playable build's). */
    solo?: boolean;
  } = {},
): Scene {
  const sim = createSim({
    seed: 'campfire',
    mode: o.solo ? 'SINGLE_PLAYER' : 'MULTIPLAYER',
    ...(o.solo ? { enemySpawns: false } : {}),
    content: o.content ?? CONTENT,
    staticWorld: FLAT_GROUND,
    campfireOn: o.on ?? true,
    config: o.night ? { light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } } } : undefined,
  });
  const players = o.players ?? {};
  const seq: Record<string, number> = {};
  const look: Record<string, number> = {};
  const place = (id: string, at: { x: number; z: number }) => {
    const m = sim.getPlayerMotion(id)!;
    sim.setPlayerMotion(id, { ...m, x: at.x, z: at.z, vx: 0, vy: 0, vz: 0 });
  };
  for (const [id, at] of Object.entries(players)) {
    sim.addPlayer(id, { displayName: id });
    place(id, at);
    seq[id] = 0;
  }
  for (const [itemId, count] of Object.entries(o.stash ?? {})) {
    expect(sim.stash.put(itemId, count)).toBe(0);
  }
  sim.events.drain();
  return {
    sim,
    look,
    place,
    run(ticks, each) {
      const events: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) {
        each?.();
        for (const id of Object.keys(players)) {
          sim.applyInput(id, {
            seq: ++seq[id]!,
            tick: sim.tick + 1,
            moveX: 0,
            moveY: 0,
            // Facing +Z unless told: away from the camp, so nobody far off watches it.
            yaw: look[id] ?? Math.PI,
            pitch: 0,
            buttons: 0,
          });
        }
        sim.tickOnce();
        events.push(...sim.events.drain());
      }
      return events;
    },
    until(done, max, each) {
      const events: SimEvent[] = [];
      for (let i = 0; i < max && !done(events); i++) events.push(...this.run(1, each));
      return events;
    },
    pos(eid) {
      const t = sim.snapshot().entities[eid]!.transform!;
      return { x: t.x, y: t.y, z: t.z };
    },
    count(id, itemId) {
      return (sim.getInventory(id)?.slots ?? []).reduce(
        (n, s) => n + (s && s.itemId === itemId ? s.count : 0),
        0,
      );
    },
    keepOut(radius) {
      const zone = sim.campfire?.zone();
      return zone ? zone.radius + radius : 0;
    },
  };
}

describe('the camp fire (#52)', () => {
  it('is not there with the switch off (every preset today)', () => {
    const s = scene({ on: false, players: { a: { x: 1.5, z: 0 } } });
    expect(s.sim.campfire).toBeUndefined();
    expect(s.sim.campfireSync()).toBeUndefined();
    s.sim.giveItem('a', 'item.wood', 1);
    expect(s.sim.handleIntent('a', { type: 'ADD_FUEL', itemId: 'item.wood' })).toBeNull();
    expect(ofType(s.run(TPS * 2), 'CAMPFIRE')).toEqual([]);
    expect(s.count('a', 'item.wood')).toBe(1);
    // Nor does a preset turn it on yet.
    const off = createSim({
      seed: 'campfire',
      mode: 'MULTIPLAYER',
      content: CONTENT,
      staticWorld: FLAT_GROUND,
    });
    expect(off.campfire).toBeUndefined();
  });

  it('starts half full at full size, burns down, and goes out once (no fuel, no light)', () => {
    const s = scene({ night: true });
    const fire = s.sim.campfire!;
    const start = fire.state();
    expect(start).toMatchObject({ lit: true, tier: 1, fuelMax: TIER.fuelMax });
    expect(start.fuel).toBeCloseTo(TIER.fuelMax * FIRE.startShare, 5);
    expect(start.radius).toBeCloseTo(TIER.fullRadius, 5);
    s.run(TPS * 10);
    expect(fire.state().fuel).toBeCloseTo(start.fuel - 10 * TIER.burnPerSecond, 3);
    // It tells clients as it burns, about once a second.
    fire.setFuel(5);
    const events = s.run(TPS * 8);
    const out = ofType(events, 'CAMPFIRE').filter((e) => e.reason === 'WENT_OUT');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ lit: false, radius: 0, safeRadius: 0, fuel: 0 });
    expect(ofType(events, 'CAMPFIRE').filter((e) => e.reason === 'TICK').length).toBeGreaterThan(2);
    expect(fire.state().lit).toBe(false);
    expect(fire.zone()).toBeNull();
    // Its light is out too: the one light model (#32) sees no fire.
    expect(s.sim.lightLevelAt({ x: 1, y: 1, z: 0 })).toBeLessThan(0.05);
  });

  it('shrinks smoothly as the last fuel burns, never below its embers until it is out', () => {
    const s = scene();
    const fire = s.sim.campfire!;
    fire.setFuel(TIER.fuelMax * FIRE.fullAtShare);
    s.run(1);
    let last = fire.state().radius;
    expect(last).toBeCloseTo(TIER.fullRadius, 1);
    let biggest = 0;
    while (fire.state().lit) {
      s.run(TPS);
      const r = fire.state().radius;
      if (!fire.state().lit) break;
      expect(r).toBeLessThanOrEqual(last + 1e-9);
      biggest = Math.max(biggest, last - r);
      expect(r).toBeGreaterThanOrEqual(TIER.fullRadius * FIRE.emberShare - 1e-9);
      last = r;
    }
    // No second of it takes more than a few percent off the radius.
    expect(biggest).toBeLessThan(TIER.fullRadius * 0.02);
    expect(fire.state().radius).toBe(0);
  });

  it('grows back no faster than its grow rate when fed, and tells clients how fast', () => {
    const s = scene({ players: { a: { x: 1.5, z: 0 } } });
    const fire = s.sim.campfire!;
    fire.setFuel(10);
    s.run(1);
    const small = fire.state().radius;
    expect(small).toBeLessThan(TIER.fullRadius * 0.4);
    s.sim.giveItem('a', 'item.wood', 3);
    for (let i = 0; i < 3; i++) {
      expect(s.sim.handleIntent('a', { type: 'ADD_FUEL', itemId: 'item.wood' })).toEqual({
        ok: true,
      });
    }
    let prev = small;
    const events = s.run(TPS * 2, () => {
      const r = fire.state().radius;
      expect(r - prev).toBeLessThanOrEqual(FIRE.growPerSecond / TPS + 1e-9);
      prev = r;
    });
    expect(fire.state().radius).toBeCloseTo(small + FIRE.growPerSecond * 2, 1);
    const tick = ofType(events, 'CAMPFIRE').find((e) => e.reason === 'TICK');
    expect(tick?.radiusPerSecond).toBeCloseTo(FIRE.growPerSecond, 5);
  });

  it('the radius and safe zone follow the content numbers', () => {
    expect(radiusForFuel(FIRE, TIER, 1)).toBeCloseTo(TIER.fullRadius, 5);
    expect(radiusForFuel(FIRE, TIER, 0)).toBeCloseTo(TIER.fullRadius * FIRE.emberShare, 5);
    // Where the fire's own light falls to the safe level (#32's falloff).
    const safe = safeRadiusFor(TIER.fullRadius, INTENSITY, FIRE.safeLevel);
    const d = safe / TIER.fullRadius;
    expect(INTENSITY * (1 - d * d) ** 2).toBeCloseTo(FIRE.safeLevel, 5);
    const s = scene();
    expect(s.sim.campfire!.state().safeRadius).toBeCloseTo(safe, 5);
  });
});

describe('feeding the fire (#52)', () => {
  it('takes one fuel item from someone in reach, once, and adds its burn time', () => {
    const s = scene({ players: { a: { x: 1.5, z: 0 } } });
    const fire = s.sim.campfire!;
    s.sim.giveItem('a', 'item.wood', 2);
    const before = fire.state().fuel;
    expect(s.sim.handleIntent('a', { type: 'ADD_FUEL', itemId: 'item.wood' })).toEqual({
      ok: true,
    });
    expect(s.count('a', 'item.wood')).toBe(1);
    expect(fire.state().fuel).toBeCloseTo(before + WOOD, 5);
    const fed = ofType(s.sim.events.drain(), 'CAMPFIRE');
    expect(fed).toHaveLength(1);
    expect(fed[0]).toMatchObject({
      reason: 'FED',
      by: s.sim.playerEntity('a'),
      itemId: 'item.wood',
    });
  });

  it('refuses out of reach, what does not burn, what you lack and a full fire, spending nothing', () => {
    const s = scene({ players: { a: { x: 1.5, z: 0 }, far: { x: 6, z: 0 } } });
    const fire = s.sim.campfire!;
    s.sim.giveItem('far', 'item.wood', 1);
    s.sim.giveItem('a', 'item.marshmallow', 1);
    s.sim.giveItem('a', 'item.wood', 1);
    const add = (id: string, itemId: unknown) =>
      s.sim.handleIntent(id, { type: 'ADD_FUEL', itemId } as never);
    expect(add('far', 'item.wood')).toEqual({ ok: false, reason: 'OUT_OF_REACH' });
    expect(add('a', 'item.marshmallow')).toEqual({ ok: false, reason: 'NOT_FUEL' });
    expect(add('a', 'item.stick')).toEqual({ ok: false, reason: 'NO_ITEM' });
    expect(add('a', 42)).toEqual({ ok: false, reason: 'INVALID_INTENT' });
    fire.setFuel(TIER.fuelMax);
    expect(add('a', 'item.wood')).toEqual({ ok: false, reason: 'FULL' });
    expect(s.count('far', 'item.wood')).toBe(1);
    expect(s.count('a', 'item.wood')).toBe(1);
    expect(s.count('a', 'item.marshmallow')).toBe(1);
  });

  it('two players feeding it in the same tick: each spends one, and none past full', () => {
    const s = scene({ players: { a: { x: 1.5, z: 0 }, b: { x: -1.5, z: 0 } } });
    const fire = s.sim.campfire!;
    s.sim.giveItem('a', 'item.wood', 1);
    s.sim.giveItem('b', 'item.wood', 1);
    fire.setFuel(TIER.fuelMax - 3 * WOOD);
    expect(s.sim.handleIntent('a', { type: 'ADD_FUEL', itemId: 'item.wood' })?.ok).toBe(true);
    expect(s.sim.handleIntent('b', { type: 'ADD_FUEL', itemId: 'item.wood' })?.ok).toBe(true);
    expect(fire.state().fuel).toBeCloseTo(TIER.fuelMax - WOOD, 5);
    expect(s.count('a', 'item.wood') + s.count('b', 'item.wood')).toBe(0);
    // Room for one more log only: the second keeps theirs.
    s.sim.giveItem('a', 'item.wood', 1);
    s.sim.giveItem('b', 'item.wood', 1);
    expect(s.sim.handleIntent('a', { type: 'ADD_FUEL', itemId: 'item.wood' })?.ok).toBe(true);
    expect(s.sim.handleIntent('b', { type: 'ADD_FUEL', itemId: 'item.wood' })).toEqual({
      ok: false,
      reason: 'FULL',
    });
    expect(fire.state().fuel).toBe(TIER.fuelMax);
    expect(s.count('a', 'item.wood')).toBe(0);
    expect(s.count('b', 'item.wood')).toBe(1);
    expect(ofType(s.sim.events.drain(), 'CAMPFIRE').filter((e) => e.reason === 'FED')).toHaveLength(
      3,
    );
  });
});

describe('the fire through the first night (#393)', () => {
  const STICK = CONTENT.require(ItemType, 'item.stick').fire!.fuelSeconds!;
  const PACE = CONTENT.require(SessionPresetType, 'session-preset.single-player').phaseSeconds;
  /** The first dawn, seconds from the start (the playable build's pace). */
  const DAWN = PACE.DAY + PACE.DUSK + PACE.NIGHT;
  /** Seconds of burning left in it. */
  const left = (s: Scene) => s.sim.campfire!.state().fuel / TIER.burnPerSecond;

  /** A single-player game whose one player feeds three wood at `at` seconds; is it lit at dawn? */
  function night(at: number | null) {
    const s = scene({ solo: true, players: { a: { x: 1.5, z: 0 } } });
    const fire = s.sim.campfire!;
    let outAt: number | null = null;
    let fed = 0;
    s.run(TPS * DAWN + 1, () => {
      const now = s.sim.tick / TPS;
      if (at !== null && fed === 0 && now >= at) {
        s.sim.giveItem('a', 'item.wood', 3);
        for (let i = 0; i < 3; i++) {
          expect(s.sim.handleIntent('a', { type: 'ADD_FUEL', itemId: 'item.wood' })).toEqual({
            ok: true,
          });
        }
        fed = 3;
        expect(s.count('a', 'item.wood')).toBe(0);
      }
      if (outAt === null && !fire.state().lit) outAt = now;
    });
    expect(s.sim.phase).toBe('DAWN');
    return { s, outAt, lit: fire.state().lit };
  }

  it('starts with the same 800 s as before and holds three wood more whenever they are fed', () => {
    const s = scene({ solo: true });
    expect(left(s)).toBeCloseTo(800, 0);
    expect(TIER.fuelMax - s.sim.campfire!.state().fuel).toBeGreaterThanOrEqual(3 * WOOD);
    expect(DAWN).toBe(1020);
  });

  it('three wood fed a minute in keep it lit past dawn', () => {
    const { s, outAt, lit } = night(60);
    expect(outAt).toBeNull();
    expect(lit).toBe(true);
    // Fed from the start's own fuel: all of it went in (1077 s in all).
    expect(left(s) + DAWN).toBeCloseTo((TIER.fuelMax * FIRE.startShare + 3 * WOOD) / 1.3, -1);
  });

  it('the same three fed late, at 700 s, keep it lit past dawn too', () => {
    const { outAt, lit } = night(700);
    expect(outAt).toBeNull();
    expect(lit).toBe(true);
  });

  it('unfed, it still goes out at about 800 s, before dawn', () => {
    const { outAt, lit } = night(null);
    expect(lit).toBe(false);
    expect(outAt).not.toBeNull();
    expect(outAt!).toBeGreaterThan(795);
    expect(outAt!).toBeLessThan(805);
  });

  it('a feed less than half of which fits is refused, and the item stays in the pack', () => {
    const s = scene({ players: { a: { x: 1.5, z: 0 } } });
    const fire = s.sim.campfire!;
    const add = (itemId: string) => s.sim.handleIntent('a', { type: 'ADD_FUEL', itemId });
    s.sim.giveItem('a', 'item.wood', 2);
    s.sim.giveItem('a', 'item.stick', 1);
    // Just under half a wood of room: wood refused, the stick (all of it fits) taken.
    fire.setFuel(TIER.fuelMax - WOOD / 2 + 1);
    expect(add('item.wood')).toEqual({ ok: false, reason: 'FULL' });
    expect(s.count('a', 'item.wood')).toBe(2);
    expect(fire.state().fuel).toBeCloseTo(TIER.fuelMax - WOOD / 2 + 1, 5);
    expect(add('item.stick')).toEqual({ ok: true });
    expect(s.count('a', 'item.stick')).toBe(0);
    // Exactly half a wood of room: taken, and the rest of it is lost to the full fire.
    fire.setFuel(TIER.fuelMax - WOOD / 2);
    expect(add('item.wood')).toEqual({ ok: true });
    expect(s.count('a', 'item.wood')).toBe(1);
    expect(fire.state().fuel).toBe(TIER.fuelMax);
    // A stick with less than half of it fitting: refused, kept.
    s.sim.giveItem('a', 'item.stick', 1);
    fire.setFuel(TIER.fuelMax - STICK / 2 + 1);
    expect(add('item.stick')).toEqual({ ok: false, reason: 'FULL' });
    expect(s.count('a', 'item.stick')).toBe(1);
  });

  it('an unfed fire shrinks with the seconds it has left exactly as it did when it held 1040', () => {
    // Before #393: it held 1040 and stayed full down to half of that.
    const before = { def: { ...FIRE, fullAtShare: 0.5 }, tier: { ...TIER, fuelMax: 1040 } };
    for (let fuel = 0; fuel <= 1040; fuel += 10) {
      expect(radiusForFuel(FIRE, TIER, fuel / TIER.fuelMax)).toBeCloseTo(
        radiusForFuel(before.def, before.tier, fuel / 1040),
        9,
      );
    }
  });
});

describe('relighting the fire (#52)', () => {
  it('needs fuel in it and a starter in the pack, and spends the starter once', () => {
    const s = scene({ players: { a: { x: 1.5, z: 0 } } });
    const fire = s.sim.campfire!;
    const relight = (itemId?: string) =>
      s.sim.handleIntent('a', { type: 'RELIGHT_FIRE', ...(itemId ? { itemId } : {}) });
    expect(relight()).toEqual({ ok: false, reason: 'ALREADY_LIT' });
    fire.setFuel(1);
    s.run(TPS * 2);
    expect(fire.state().lit).toBe(false);
    // Its embers gone cold as well (#394).
    s.run(TPS * FIRE.embersSeconds);
    // Out and empty: feed it first.
    s.sim.giveItem('a', 'item.torch', 2);
    expect(relight()).toEqual({ ok: false, reason: 'NO_FUEL' });
    s.sim.giveItem('a', 'item.wood', 1);
    expect(s.sim.handleIntent('a', { type: 'ADD_FUEL', itemId: 'item.wood' })?.ok).toBe(true);
    expect(fire.state().lit).toBe(false);
    expect(relight('item.stick')).toEqual({ ok: false, reason: 'NOT_A_STARTER' });
    expect(s.count('a', 'item.torch')).toBe(2);
    expect(relight()).toEqual({ ok: true });
    expect(s.count('a', 'item.torch')).toBe(1);
    expect(fire.state().lit).toBe(true);
    expect(relight()).toEqual({ ok: false, reason: 'ALREADY_LIT' });
    expect(s.count('a', 'item.torch')).toBe(1);
    const relit = ofType(s.sim.events.drain(), 'CAMPFIRE').filter((e) => e.reason === 'RELIT');
    expect(relit).toHaveLength(1);
    expect(relit[0]).toMatchObject({ itemId: 'item.torch', by: s.sim.playerEntity('a') });
    // It grows back from nothing, smoothly.
    expect(fire.state().radius).toBe(0);
    s.run(TPS);
    expect(fire.state().radius).toBeCloseTo(FIRE.growPerSecond, 1);
  });

  it('while its embers glow, wood alone brings it back (#394)', () => {
    const s = scene({ players: { a: { x: 1.5, z: 0 } } });
    const fire = s.sim.campfire!;
    fire.setFuel(1);
    s.run(TPS * (FIRE.embersSeconds - 2));
    expect(fire.state().lit).toBe(false);
    s.sim.giveItem('a', 'item.wood', 1);
    expect(s.sim.handleIntent('a', { type: 'ADD_FUEL', itemId: 'item.wood' })?.ok).toBe(true);
    expect(fire.state().lit).toBe(true);
    s.run(TPS);
    expect(fire.state().radius).toBeCloseTo(FIRE.growPerSecond, 1);
  });

  it('says how long its embers still glow, and wood alone lights it exactly that long (#394)', () => {
    const s = scene({ players: { a: { x: 1.5, z: 0 } } });
    const fire = s.sim.campfire!;
    expect(fire.state().embersLeft).toBe(0);
    fire.setLit(false);
    s.run(1);
    // Put out with fuel in it: there are no embers to feed.
    expect(fire.state().embersLeft).toBe(0);
    fire.setLit(true);
    fire.setFuel(1);
    const events = s.until(() => !fire.state().lit, TPS * 5);
    const out = ofType(events, 'CAMPFIRE').find((e) => e.reason === 'WENT_OUT');
    expect(out?.embersLeft).toBeCloseTo(FIRE.embersSeconds, 0);
    s.run(TPS * 10);
    expect(fire.state().embersLeft).toBeCloseTo(FIRE.embersSeconds - 10, 0);
    s.run(Math.ceil(TPS * fire.state().embersLeft!));
    expect(fire.state().embersLeft).toBe(0);
    s.sim.giveItem('a', 'item.wood', 1);
    expect(s.sim.handleIntent('a', { type: 'ADD_FUEL', itemId: 'item.wood' })?.ok).toBe(true);
    expect(fire.state().lit).toBe(false);
  });

  it('tells clients about its embers every second, and on the tick they are cold (#394)', () => {
    const s = scene({ players: { a: { x: 1.5, z: 0 } } });
    const fire = s.sim.campfire!;
    fire.setFuel(1);
    s.until(() => !fire.state().lit, TPS * 5);
    let since = 0;
    let told = Infinity;
    for (let t = 0; t < TPS * (FIRE.embersSeconds + 5); t++) {
      const events = ofType(s.run(1), 'CAMPFIRE');
      since++;
      for (const e of events) {
        expect(e.embersFor).toBe(FIRE.embersSeconds);
        expect(e.embersLeft).toBeLessThan(told);
        told = e.embersLeft!;
        since = 0;
      }
      if (told > 0) expect(since).toBeLessThanOrEqual(TPS * FIRE.syncEverySeconds);
      // Cold is told on the very tick wood alone stops working.
      expect(told === 0).toBe(fire.state().embersLeft === 0);
    }
    expect(told).toBe(0);
  });

  it('without a starter: refused, and the pack is untouched', () => {
    const s = scene({ players: { a: { x: 1.5, z: 0 } } });
    const fire = s.sim.campfire!;
    s.sim.campfire!.setLit(false);
    s.sim.giveItem('a', 'item.wood', 1);
    expect(s.sim.handleIntent('a', { type: 'RELIGHT_FIRE' })).toEqual({
      ok: false,
      reason: 'NO_ITEM',
    });
    expect(s.sim.handleIntent('a', { type: 'RELIGHT_FIRE', itemId: 'item.torch' })).toEqual({
      ok: false,
      reason: 'NO_ITEM',
    });
    expect(s.count('a', 'item.wood')).toBe(1);
    expect(fire.state().lit).toBe(false);
  });

  it('the starter can be made without a burning fire', () => {
    const recipes = CONTENT.all(RecipeType).filter((r) =>
      r.outputs.some((o) => o.item === 'item.torch'),
    );
    expect(recipes.length).toBeGreaterThan(0);
    for (const recipe of recipes) expect(recipe.station).toBe('NONE');
    expect(CONTENT.require(ItemType, 'item.torch').fire?.starter).toBe(true);
  });
});

describe('the safe zone (#52)', () => {
  it("the Hollowman's minions fear fire in their data; a wild chihuahua does not", () => {
    for (const id of [
      'enemy.hollowed',
      'enemy.bark-skin',
      'enemy.rattler',
      'enemy.needle-crow',
      'enemy.snot-meat',
    ]) {
      expect(CONTENT.require(EnemyType, id).fearsFire).toBe(true);
    }
    expect(CONTENT.require(EnemyType, 'enemy.wild-chihuahua').fearsFire).toBe(false);
  });

  it('a Hollowed never enters it: it prowls along the edge instead of running on the spot', () => {
    const s = scene({ night: true, players: { a: { x: 0.5, z: 1.5 } } });
    const fire = s.sim.campfire!;
    fire.setFuel(TIER.fuelMax);
    const body = CONTENT.require(EnemyType, 'enemy.hollowed').body.radius;
    const h = s.sim.spawnEnemy('enemy.hollowed', { x: 18, z: 0 });
    let moved = 0;
    let last = s.pos(h);
    const seenStates = new Set<string>();
    const events = s.run(TPS * 30, () => {
      const p = s.pos(h);
      expect(dist(p)).toBeGreaterThanOrEqual(s.keepOut(body) - 0.05);
      if (s.sim.tick > TPS * 12) moved += dist(p, last);
      last = p;
      seenStates.add(s.sim.getAi(h)!.state);
    });
    expect(seenStates.has('CHASE')).toBe(true);
    // At the edge, not off somewhere...
    expect(dist(s.pos(h))).toBeLessThan(s.keepOut(body) + 2);
    // ...and moving along it (about a walk), not stuck or sprinting.
    expect(moved / 18).toBeGreaterThan(0.3);
    expect(moved / 18).toBeLessThan(CONTENT.require(EnemyType, 'enemy.hollowed').runSpeed);
    // Nobody by the fire got hurt.
    expect(
      ofType(events, 'ENTITY_DAMAGED').filter((e) => e.entityId === s.sim.playerEntity('a')),
    ).toEqual([]);
  });

  it('three round someone at its edge stay out, and the one waiting its turn keeps moving (#372)', () => {
    const body = CONTENT.require(EnemyType, 'enemy.hollowed').body.radius;
    const s = scene({ night: true, players: { a: { x: 0, z: 0 } } });
    const fire = s.sim.campfire!;
    fire.setFuel(TIER.fuelMax);
    s.run(1);
    // A step out of the safe ground, where they still reach from outside: nobody in it is struck (#394).
    s.place('a', { x: s.keepOut(body) - 0.3, z: 0 });
    const ids = [-1, 0, 1].map((z) =>
      s.sim.spawnEnemy('enemy.hollowed', { x: s.keepOut(body) + 5, z }),
    );
    const still = ids.map(() => 0);
    const longest = ids.map(() => 0);
    let was = ids.map((id) => s.pos(id));
    const hits = ofType(
      // Long enough for all three to notice them, whichever way their first stroll leads.
      s.run(TPS * 25, () => {
        fire.setFuel(TIER.fuelMax);
        const now = ids.map((id) => s.pos(id));
        now.forEach((p, i) => {
          expect(dist(p)).toBeGreaterThanOrEqual(s.keepOut(body) - 0.05);
          // Before it has noticed them and once they are down, it may stand as it likes.
          const busy = s.sim.getAi(ids[i]!)!.state !== 'CHASE' || dist(p, was[i]!) > 0.005;
          still[i] = busy ? 0 : still[i]! + 1;
          longest[i] = Math.max(longest[i]!, still[i]!);
        });
        was = now;
      }),
      'ENTITY_DAMAGED',
    ).length;
    expect(hits).toBeGreaterThan(5);
    for (const ticks of longest) expect(ticks / TPS).toBeLessThan(1);
  });

  it('once the fire is out the same Hollowed comes in', () => {
    const s = scene({ night: true, players: { a: { x: 0.5, z: 1.5 } } });
    const fire = s.sim.campfire!;
    fire.setFuel(TIER.fuelMax);
    const h = s.sim.spawnEnemy('enemy.hollowed', { x: 18, z: 0 });
    s.run(TPS * 10);
    fire.setLit(false);
    s.run(TPS * 6);
    expect(dist(s.pos(h), { x: 0.5, z: 1.5 })).toBeLessThan(2.5);
  });

  it('what is inside when it grows walks out the shortest way, never jumping', () => {
    const s = scene();
    const fire = s.sim.campfire!;
    fire.setFuel(5);
    s.run(1);
    const def = CONTENT.require(EnemyType, 'enemy.hollowed');
    const h = s.sim.spawnEnemy('enemy.hollowed', { x: 0, z: 5 });
    s.run(2);
    expect(dist(s.pos(h))).toBeGreaterThan(s.keepOut(def.body.radius));
    fire.setFuel(TIER.fuelMax);
    const from = s.pos(h);
    expect(dist(from)).toBeLessThan(
      safeRadiusFor(TIER.fullRadius, INTENSITY, FIRE.safeLevel) + def.body.radius - 1,
    );
    let last = from;
    let maxStep = 0;
    s.run(TPS * 6, () => {
      const p = s.pos(h);
      maxStep = Math.max(maxStep, dist(p, last));
      // Straight out while inside: away from the centre, barely turning.
      if (dist(p) < s.keepOut(def.body.radius)) {
        const turn = Math.atan2(p.z, p.x) - Math.atan2(from.z, from.x);
        expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.1);
      }
      last = p;
    });
    expect(maxStep).toBeLessThanOrEqual(def.runSpeed / TPS + 0.05);
    expect(dist(s.pos(h))).toBeGreaterThanOrEqual(s.keepOut(def.body.radius) - 0.05);
  });

  it('a lunge after someone stepping back into it stops at the edge (#369)', () => {
    const body = CONTENT.require(EnemyType, 'enemy.hollowed').body.radius;
    /** How near the fire it gets in the swing, against the edge it had as that began. */
    const lunge = (lit: boolean) => {
      const s = scene({ night: true, players: { a: { x: 0, z: 0 } } });
      const fire = s.sim.campfire!;
      const keep = () => fire.setFuel(TIER.fuelMax);
      keep();
      s.run(1);
      const edge = s.keepOut(body);
      let x = edge - 0.3;
      s.place('a', { x, z: 0 });
      const h = s.sim.spawnEnemy('enemy.hollowed', { x: edge + 5, z: 0 });
      const started = s.until(
        (e) => ofType(e, 'ATTACK_STARTED').some((v) => v.entityId === h),
        TPS * 30,
        keep,
      );
      expect(ofType(started, 'ATTACK_STARTED').length).toBeGreaterThan(0);
      if (!lit) fire.setLit(false);
      let nearest = Infinity;
      s.run(8, () => {
        if (lit) keep();
        // Back towards the fire at a walk.
        x -= 3.6 / TPS;
        s.place('a', { x, z: 0 });
        nearest = Math.min(nearest, dist(s.pos(h)));
      });
      return nearest - edge;
    };
    // By a dead fire the same swing carries it past where the edge was...
    expect(lunge(false)).toBeLessThan(-0.05);
    // ...by a burning one it stays out.
    expect(lunge(true)).toBeGreaterThanOrEqual(-0.001);
  });

  it('a swing under way is pulled once the fire grows over the one swinging it', () => {
    // A fire that grows back at once (its content's highest grow rate), so the zone covers a
    // Hollowed in the middle of its wind-up; the real fire's growth never catches a swing.
    const fast = loadGameContent();
    Object.assign(fast.all(CampfireType)[0]!, { growPerSecond: 60 });
    const hits = (feed: boolean) => {
      const s = scene({ night: true, players: { a: { x: 0, z: 0 } }, content: fast });
      const fire = s.sim.campfire!;
      const low = 45;
      fire.setFuel(low);
      s.run(1);
      const body = CONTENT.require(EnemyType, 'enemy.hollowed').body.radius;
      // A step out of the safe ground, where a Hollowed outside still reaches.
      s.place('a', { x: s.keepOut(body) - 0.3, z: 0 });
      const h = s.sim.spawnEnemy('enemy.hollowed', { x: 14, z: 0 });
      const me = s.sim.playerEntity('a')!;
      s.until(
        (e) => ofType(e, 'ATTACK_STARTED').some((x) => x.entityId === h),
        TPS * 30,
        () => fire.setFuel(low),
      );
      if (feed) fire.setFuel(TIER.fuelMax);
      let inside = 0;
      let insideAtAll = false;
      const after = s.run(TPS, () => {
        if (!feed) fire.setFuel(low);
        if (dist(s.pos(h)) >= s.keepOut(body)) {
          inside = 0;
          return;
        }
        inside += 1;
        // The zone grows at the end of a tick; by the end of the next one inside, no swing is
        // under way, wind-up or strike (it is pulled before that tick's blows).
        const phase = s.sim.snapshot().entities[h]?.combat?.phase;
        if (inside >= 2) expect(phase === 'WINDUP' || phase === 'ACTIVE').toBe(false);
        insideAtAll = true;
      });
      if (feed) expect(insideAtAll).toBe(true);
      return ofType(after, 'ENTITY_DAMAGED').filter((e) => e.sourceId === h && e.entityId === me)
        .length;
    };
    // The same swing lands when the fire stays low...
    expect(hits(false)).toBeGreaterThan(0);
    // ...and is pulled when the zone grows over the Hollowed mid-swing.
    expect(hits(true)).toBe(0);
  });

  it('a Bark Skin held inside strikes no one who walks up to it there', () => {
    const s = scene({ night: true, players: { a: { x: 0, z: 20 } } });
    const fire = s.sim.campfire!;
    fire.setFuel(TIER.fuelMax);
    // It was there before the fire grew over it, and someone faces it (it strikes while held).
    fire.setLit(false);
    const bark = s.sim.spawnEnemy('enemy.bark-skin', { x: 0, z: 4 });
    s.look.a = 0; // facing −Z, at it
    s.run(TPS);
    fire.setLit(true);
    s.run(TPS * 6);
    const body = CONTENT.require(EnemyType, 'enemy.bark-skin').body.radius;
    const at = s.pos(bark);
    expect(dist(at)).toBeLessThan(s.keepOut(body));
    // Right up to it, still watching.
    s.place('a', { x: at.x, z: at.z + 1 });
    const events = s.run(TPS * 4);
    expect(dist(s.pos(bark), at)).toBeLessThan(0.05);
    expect(ofType(events, 'ATTACK_STARTED').filter((e) => e.entityId === bark)).toEqual([]);
    expect(ofType(events, 'ENTITY_DAMAGED').filter((e) => e.sourceId === bark)).toEqual([]);
  });

  it('a Needle Crow will not dive on someone by a burning fire, and will by a dead one', () => {
    const crowDives = (lit: boolean) => {
      const s = scene({ players: { a: { x: 7, z: 0 } } });
      const fire = s.sim.campfire!;
      fire.setFuel(TIER.fuelMax);
      if (!lit) fire.setLit(false);
      s.sim.spawnEnemy('enemy.needle-crow', { x: 11, z: 0 });
      return ofType(s.run(TPS * 10), 'ENEMY_DIVED').length;
    };
    expect(crowDives(true)).toBe(0);
    expect(crowDives(false)).toBeGreaterThan(0);
  });
});

describe('Snot Meat and the fire (#52)', () => {
  const FAR = { a: { x: 40, z: 40 } };
  /** A raid at a fire held at `fuel` seconds (or out) for a minute. */
  const raid = (fuel: number | 'out') => {
    const s = scene({ players: FAR, stash: { 'item.wood': 3 } });
    const fire = s.sim.campfire!;
    const hold = () => (fuel === 'out' ? fire.setLit(false) : fire.setFuel(fuel));
    hold();
    s.run(TPS * 3);
    const snot = s.sim.spawnEnemy('enemy.snot-meat', { x: STASH.x, z: STASH.z - 8 });
    return { s, snot, events: s.run(TPS * 60, hold) };
  };

  it('a full fire keeps him from the stash', () => {
    const { s, events } = raid(TIER.fuelMax);
    expect(ofType(events, 'ENEMY_STOLE')).toEqual([]);
    expect(s.sim.stash.count('item.wood')).toBe(3);
  });

  it('a low fire whose light no longer reaches the stash lets him in', () => {
    // Burnt down near its embers: lit, but its safe zone falls short of the stash.
    const low = 45;
    const { s, events } = raid(low);
    expect(s.sim.campfire!.state().lit).toBe(true);
    expect(s.keepOut(0.4)).toBeLessThan(dist(STASH));
    expect(ofType(events, 'ENEMY_STOLE')).toHaveLength(1);
  });

  it('a dead fire lets him in', () => {
    const { events } = raid('out');
    expect(ofType(events, 'ENEMY_STOLE')).toHaveLength(1);
  });

  /**
   * He raids an ember fire held low; the moment he has an item, `watchers` turn to him (yaw π:
   * facing +Z, toward camp) and the fire is fed to full: its zone grows over him where he stands.
   */
  const caught = (watchers: Record<string, { x: number; z: number }>) => {
    const s = scene({ players: watchers, stash: { 'item.wood': 3 } });
    for (const id of Object.keys(watchers)) s.look[id] = 0;
    const fire = s.sim.campfire!;
    const low = 45;
    fire.setFuel(low);
    const snot = s.sim.spawnEnemy('enemy.snot-meat', { x: STASH.x, z: STASH.z - 8 });
    const events = s.until(
      () => s.sim.getAi(snot)?.carrying !== null && s.sim.getAi(snot) !== undefined,
      TPS * 60,
      () => fire.setFuel(low),
    );
    expect(ofType(events, 'ENEMY_STOLE')).toHaveLength(1);
    for (const id of Object.keys(watchers)) s.look[id] = Math.PI;
    fire.setFuel(TIER.fuelMax);
    return { s, snot, fire };
  };

  it('watched as the fire grows over him, he stays frozen inside; unwatched, he walks out with it', () => {
    const { s, snot } = caught({ w: { x: STASH.x, z: STASH.z - 18 } });
    const def = CONTENT.require(EnemyType, 'enemy.snot-meat');
    const at = s.pos(snot);
    // Held: the zone grows over him, and he does not move, steal or strike for seconds.
    const held = s.run(TPS * 5);
    expect(dist(s.pos(snot), at)).toBeLessThan(0.05);
    expect(dist(s.pos(snot))).toBeLessThan(s.keepOut(def.body.radius));
    expect(s.sim.getAi(snot)?.carrying).toBe('item.wood');
    expect(ofType(held, 'ENEMY_STOLE')).toEqual([]);
    expect(ofType(held, 'ENTITY_DAMAGED')).toEqual([]);
    // Nobody looks: straight out, no jump, still carrying it.
    s.look.w = 0;
    let last = s.pos(snot);
    let maxStep = 0;
    const carried = new Set<string>();
    let out = false;
    const events = s.run(TPS * 30, () => {
      const ai = s.sim.getAi(snot);
      if (!ai) return;
      const p = s.pos(snot);
      maxStep = Math.max(maxStep, dist(p, last));
      last = p;
      if (ai.carrying !== null) carried.add(ai.carrying);
      if (dist(p) >= s.keepOut(def.body.radius)) out = true;
    });
    expect(out).toBe(true);
    expect([...carried]).toEqual(['item.wood']);
    expect(maxStep).toBeLessThanOrEqual(def.runSpeed / TPS + 0.05);
    expect(ofType(events, 'ENEMY_ESCAPED')[0]?.itemId ?? s.sim.getAi(snot)?.carrying).toBe(
      'item.wood',
    );
    // Nothing dropped by magic: two in the stash, one with him, none on the ground.
    expect(s.sim.stash.count('item.wood')).toBe(2);
    expect(
      Object.values(s.sim.snapshot().entities).filter((e) => e.item?.itemId === 'item.wood'),
    ).toEqual([]);
  });

  it('with two players, either one looking holds him inside', () => {
    const { s, snot } = caught({
      a: { x: STASH.x - 4, z: STASH.z - 30 },
      b: { x: STASH.x + 4, z: STASH.z - 30 },
    });
    const at = s.pos(snot);
    s.look.b = 0; // only a looks
    s.run(TPS * 3);
    expect(dist(s.pos(snot), at)).toBeLessThan(0.05);
    s.look.a = 0;
    s.look.b = Math.PI; // only b
    s.run(TPS * 3);
    expect(dist(s.pos(snot), at)).toBeLessThan(0.05);
    s.look.b = 0; // nobody
    s.run(TPS * 2);
    expect(dist(s.pos(snot), at)).toBeGreaterThan(1);
  });
});
