import {
  ContainerType,
  ItemType,
  LootTableType,
  RARITIES,
  loadGameContent,
  type ContentRegistry,
} from '@fch/content';
import { INPUT_BUTTON, INTERACTION_REACH, type Intent, type SimEvent } from '@fch/protocol';
import { createRng } from '@fch/shared';
import type { PoiSite } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOT } from '../src/loot/config';
import { containerSites, type ContainerSite } from '../src/loot/loot';
import { createLootRoller, type LootContext } from '../src/loot/roll';
import { createSim } from '../src/sim';

/** Game content plus small tables whose results a test can predict. */
function testContent(): ContentRegistry {
  return loadGameContent()
    .register([
      LootTableType.define({
        id: 'loot-table.test-box',
        guaranteed: [{ item: 'item.wood', count: [3, 3] }],
        entries: [{ kind: 'TABLE', table: 'loot-table.test-inner', weight: 1 }],
      }),
      LootTableType.define({
        id: 'loot-table.test-inner',
        entries: [
          { kind: 'ITEM', item: 'item.stone', count: [2, 2], weight: 1 },
          { kind: 'ITEM', item: 'item.bone', weight: 1000, minRing: 3 },
        ],
      }),
      LootTableType.define({
        id: 'loot-table.test-nothing',
        rolls: [5, 5],
        entries: [{ kind: 'NOTHING', weight: 1 }],
      }),
      ItemType.define({
        id: 'item.test-relic',
        name: 'Test relic',
        description: 'Rare, for tests.',
        rarity: 'RARE',
        category: 'RESOURCE',
        stackSize: 1,
        weight: 0.1,
        usableBy: 'PLAYER',
        asset: 'models/items/bone',
        icon: { paths: ['M0 0L1 1Z'] },
      }),
      LootTableType.define({
        id: 'loot-table.test-relic',
        entries: [{ kind: 'ITEM', item: 'item.test-relic', weight: 1 }],
      }),
      ContainerType.define({
        id: 'container.test-box',
        name: 'Test box',
        form: 'CRATE',
        table: 'loot-table.test-box',
        parts: ['poi-part.hidden-tin'],
        searchSeconds: 0.5,
      }),
    ])
    .assertValid();
}
const CONTENT = testContent();

const ofType = <K extends SimEvent['type']>(events: readonly SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

const ctx = (patch: Partial<LootContext> = {}): LootContext => ({
  ring: 1,
  phase: 'DAY',
  inLight: true,
  mark: 0,
  ...patch,
});

describe('rolling loot tables', () => {
  const roller = createLootRoller(CONTENT);

  it('gives guaranteed drops, rolls nested tables, and keeps lines out below their ring', () => {
    const near = roller.roll('loot-table.test-box', ctx({ ring: 1 }), createRng('a'));
    expect(near).toEqual([
      { itemId: 'item.wood', count: 3, guaranteed: true },
      { itemId: 'item.stone', count: 2 },
    ]);
    const far = roller.roll('loot-table.test-box', ctx({ ring: 3 }), createRng('a'));
    expect(far.map((i) => i.itemId)).toContain('item.bone');
  });

  it('can come up empty, and gives nothing for an unknown table', () => {
    expect(roller.roll('loot-table.test-nothing', ctx(), createRng('b'))).toEqual([]);
    expect(roller.roll('loot-table.nope', ctx(), createRng('b'))).toEqual([]);
  });

  it('is reproducible: the same stream gives the same loot', () => {
    for (const table of ['loot-table.supply-crate', 'loot-table.backpack', 'loot-table.cooler']) {
      const a = roller.roll(table, ctx({ ring: 2 }), createRng(`r:${table}`));
      const b = roller.roll(table, ctx({ ring: 2 }), createRng(`r:${table}`));
      expect(a).toEqual(b);
    }
  });

  /** Mean rarity index of the items `n` rolls of `table` give, by unit. */
  function meanRarity(table: string, c: LootContext, n = 4000): number {
    const rng = createRng(`mean:${table}:${c.ring}:${c.phase}:${c.inLight}`);
    let sum = 0;
    let units = 0;
    for (let i = 0; i < n; i++) {
      for (const { itemId, count } of roller.roll(table, c, rng)) {
        const rarity = CONTENT.get(ItemType, itemId)?.rarity ?? 'NORMAL';
        sum += RARITIES.indexOf(rarity) * count;
        units += count;
      }
    }
    return sum / units;
  }

  it('gives rarer loot in ring 4 than in ring 1 (statistically, on the shipped tables)', () => {
    for (const table of ['loot-table.gear', 'loot-table.supply-crate', 'loot-table.backpack']) {
      const ring1 = meanRarity(table, ctx({ ring: 1 }));
      const ring4 = meanRarity(table, ctx({ ring: 4 }));
      expect(ring4, table).toBeGreaterThan(ring1 * 1.5);
    }
  });

  it('gives rarer loot at night outside firelight than in it', () => {
    const lit = meanRarity('loot-table.gear', ctx({ phase: 'NIGHT', inLight: true }));
    const dark = meanRarity('loot-table.gear', ctx({ phase: 'NIGHT', inLight: false }));
    expect(dark).toBeGreaterThan(lit * 1.2);
    // By day, light makes no difference: daylight counts as light and the rule is for night.
    expect(roller.rarityFactor('UNCOMMON', ctx({ phase: 'DAY', inLight: false }))).toBe(
      roller.rarityFactor('UNCOMMON', ctx({ phase: 'DAY', inLight: true })),
    );
  });

  it('weighs a ring’s own tier fully, and rarer and commoner tiers less', () => {
    expect(roller.rarityFactor('NORMAL', ctx({ ring: 1 }))).toBe(1);
    expect(roller.rarityFactor('EPIC', ctx({ ring: 4 }))).toBe(1);
    expect(roller.rarityFactor('UNCOMMON', ctx({ ring: 1 }))).toBeCloseTo(DEFAULT_LOOT.aboveTier);
    expect(roller.rarityFactor('NORMAL', ctx({ ring: 2 }))).toBeCloseTo(DEFAULT_LOOT.belowTier);
  });
});

describe('containers in the world', () => {
  const poi = (id: number, ring: number, parts: [string, number][]): PoiSite => ({
    id,
    poi: 'poi.hollowed-campsite',
    ring,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    radius: 6,
    variant: '',
    parts: parts.map(([part, loot], i) => ({
      part,
      slot: 'LOOT',
      x: i,
      y: 0,
      z: 0,
      yaw: 0,
      loot,
    })),
    hooks: [],
  });

  it('finds every part a container claims, in a stable order, with at least one roll', () => {
    const sites = containerSites(
      [
        poi(4, 2, [
          ['poi-part.supply-crate', 2],
          ['poi-part.carved-warning', 0],
          ['poi-part.overturned-cooler', 0],
        ]),
        poi(9, 3, [['poi-part.spilled-backpack', 0]]),
      ],
      CONTENT,
    );
    expect(sites.map((s) => [s.id, s.container, s.poi, s.part, s.ring, s.rolls])).toEqual([
      [0, 'container.supply-crate', 4, 0, 2, 2],
      [1, 'container.cooler', 4, 2, 2, 1],
      [2, 'container.backpack', 9, 0, 3, 1],
    ]);
  });

  /** A container 1.5 m in front of the first player (who spawns at (2, y, 0) facing −Z). */
  const box = (id = 0, z = -1.5): ContainerSite => ({
    id,
    container: 'container.test-box',
    poi: 7,
    part: id,
    x: 2,
    y: 0,
    z,
    yaw: 0,
    ring: 1,
    rolls: 1,
  });

  function setup(seed = 'loot', despawnSeconds = 2, at = -1.5) {
    const sim = createSim({
      seed,
      mode: 'SINGLE_PLAYER',
      content: CONTENT,
      containers: [box(0, at)],
      config: { loot: { despawnSeconds } },
    });
    const eid = sim.addPlayer('p1', { displayName: 'P1' });
    sim.events.drain();
    const act = (intent: Intent) => sim.handleIntent('p1', intent);
    const ticks = (n: number) => {
      for (let i = 0; i < n; i++) sim.tickOnce();
    };
    const items = () =>
      Object.entries(sim.snapshot().entities)
        .filter(([, e]) => e.item)
        .map(([id, e]) => ({ id: Number(id), ...e.item!, x: e.transform!.x, z: e.transform!.z }));
    return { sim, eid, act, ticks, items };
  }

  it('is searched once: the finds spill out beside it, and everyone learns it is empty', () => {
    const { sim, eid, act, ticks, items } = setup();
    expect(act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } })).toEqual({
      ok: true,
    });
    ticks(10);
    const events = sim.events.drain();
    expect(ofType(events, 'CONTAINER_SEARCHED')).toEqual([
      expect.objectContaining({
        entityId: eid,
        audience: 'p1',
        containerId: 0,
        items: [
          { itemId: 'item.wood', count: 3 },
          { itemId: 'item.stone', count: 2 },
        ],
      }),
    ]);
    expect(ofType(events, 'CONTAINERS_CHANGED')).toEqual([
      expect.objectContaining({ searched: [0] }),
    ]);
    const spilled = items();
    expect(spilled.map((i) => [i.itemId, i.count])).toEqual([
      ['item.wood', 3],
      ['item.stone', 2],
    ]);
    const me = sim.getPlayerMotion('p1')!;
    const { side, spread, distance } = DEFAULT_LOOT.containerSpill;
    const toMe = Math.atan2(me.x - 2, me.z + 1.5);
    const offLine = spilled.map((i) => {
      const d = Math.hypot(i.x - 2, i.z + 1.5);
      expect(d).toBeGreaterThanOrEqual(distance.min - 1e-6);
      expect(d).toBeLessThanOrEqual(distance.max + 1e-6);
      // Beside the container: well off the line to the searcher (not between them and it, where
      // a third-person camera puts the player's legs, nor behind it), within the side's arc.
      const a = Math.atan2(i.x - 2, i.z + 1.5) - toMe;
      const off = (Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI;
      expect(Math.abs(off)).toBeGreaterThanOrEqual(side - spread - 1e-6);
      expect(Math.abs(off)).toBeLessThanOrEqual(side + spread + 1e-6);
      return Math.sign(off);
    });
    // One on each side.
    expect(offLine.sort()).toEqual([-1, 1]);
    expect(sim.getContainer(0)).toEqual({
      container: 'container.test-box',
      ring: 1,
      searched: true,
    });
    expect(act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } })).toEqual({
      ok: false,
      reason: 'DEPLETED',
    });
    expect(sim.containerSync()).toMatchObject({
      type: 'CONTAINERS_CHANGED',
      searched: [0],
      full: true,
    });
  });

  it('always leaves a find within reach of whoever searched it, even from the edge of reach (#341)', () => {
    // The container's edge (radius 0.35) at the very edge of reach: its finds, 0.55 to 0.7 m
    // beside it, would land beyond a pickup's reach (1.6 m from an item's 0.25 m edge).
    const edge = -(INTERACTION_REACH + 0.35 - 0.01);
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const { sim, act, ticks, items } = setup(seed, 30, edge);
      expect(act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } })).toEqual({
        ok: true,
      });
      ticks(10);
      const me = sim.getPlayerMotion('p1')!;
      const spilled = items();
      expect(spilled.length).toBeGreaterThan(0);
      const near = spilled.filter((i) => Math.hypot(i.x - me.x, i.z - me.z) <= INTERACTION_REACH);
      expect(near.length, seed).toBeGreaterThan(0);
      // And it can be picked up from where they stand.
      expect(
        act({ type: 'BEGIN_INTERACTION', target: { kind: 'WORLD_ITEM', id: near[0]!.id } }),
      ).toEqual({ ok: true });
      // The others still land beside the container, as before.
      for (const i of spilled.slice(1)) {
        const d = Math.hypot(i.x - 2, i.z - edge);
        expect(d).toBeGreaterThanOrEqual(DEFAULT_LOOT.containerSpill.distance.min - 1e-6);
      }
    }
  });

  it('holds the same loot in the same world, whenever it is opened', () => {
    const a = setup('same');
    a.act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } });
    a.ticks(10);
    const b = setup('same');
    b.ticks(37); // later, after other things drew from the sim's streams
    b.act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } });
    b.ticks(10);
    // The same things in the same places; only when they rot differs (from when it was opened).
    const strip = (xs: ReturnType<typeof a.items>) =>
      xs.map(({ id: _id, rotsAtTick: _rots, ...rest }) => rest);
    expect(strip(b.items())).toEqual(strip(a.items()));
  });

  it('lets common loot rot away if nobody picks it up, but never a guaranteed drop', () => {
    const { sim, act, ticks, items } = setup('rot', 2);
    act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } });
    ticks(10);
    expect(items()).toHaveLength(2);
    // Clients are told when each one rots (they blink it over its last 20 s); never for the wood.
    const rotsAt = Object.fromEntries(items().map((i) => [i.itemId, i.rotsAtTick]));
    expect(rotsAt['item.stone']).toBeGreaterThan(sim.tick);
    expect(rotsAt['item.wood']).toBeUndefined();
    ticks(39);
    expect(items()).toHaveLength(2);
    ticks(2);
    // The stone (a weighted pick) rotted; the wood came from the table's `guaranteed` line.
    expect(items().map((i) => i.itemId)).toEqual(['item.wood']);
    ticks(400);
    expect(items().map((i) => i.itemId)).toEqual(['item.wood']);
  });

  it('never rots rare loot', () => {
    const { sim, ticks, items } = setup('rare', 1);
    sim.dropLoot('loot-table.test-relic', { x: 5, y: 0, z: 5 });
    sim.dropLoot('loot-table.test-nothing', { x: 5, y: 0, z: 5 });
    ticks(200);
    expect(items().map((i) => i.itemId)).toEqual(['item.test-relic']);
  });

  it('tells no client what is inside before the search ends', () => {
    const { sim, act, ticks, items } = setup();
    act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } });
    ticks(9); // one tick short of done
    const before = JSON.stringify([sim.events.drain(), sim.snapshot(), sim.containerSync()]);
    expect(before).not.toMatch(/item\.(wood|stone)/);
    expect(items()).toEqual([]);
    ticks(1);
    expect(ofType(sim.events.drain(), 'CONTAINER_SEARCHED')).toHaveLength(1);
  });

  /** Two players side by side before the box (multiplayer). */
  function pair() {
    const sim = createSim({
      seed: 'pair',
      mode: 'MULTIPLAYER',
      content: CONTENT,
      containers: [box(0)],
    });
    const a = sim.addPlayer('a', { displayName: 'A' });
    const b = sim.addPlayer('b', { displayName: 'B' });
    const at = sim.getPlayerMotion('a')!;
    sim.setPlayerMotion('b', { ...at, x: at.x + 0.3 });
    sim.events.drain();
    const begin = (who: string) =>
      sim.handleIntent(who, { type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } });
    return { sim, a, b, begin };
  }

  it('lets one player search it at a time: the second is told someone is on it', () => {
    const { sim, a, begin } = pair();
    expect(begin('a')).toEqual({ ok: true });
    expect(begin('b')).toEqual({ ok: false, reason: 'IN_USE' });
    for (let i = 0; i < 10; i++) sim.tickOnce();
    const searched = ofType(sim.events.drain(), 'CONTAINER_SEARCHED');
    expect(searched.map((e) => e.entityId)).toEqual([a]);
    expect(begin('b')).toEqual({ ok: false, reason: 'DEPLETED' });
  });

  it('spills exactly once when two players start searching in the same tick', () => {
    const { sim, begin } = pair();
    const dropped = () => Object.values(sim.snapshot().entities).filter((e) => e.item).length;
    // Both requests arrive before the tick runs; one is refused.
    const results = [begin('a'), begin('b')];
    expect(results.filter((r) => r?.ok)).toHaveLength(1);
    for (let i = 0; i < 30; i++) sim.tickOnce();
    const events = sim.events.drain();
    expect(ofType(events, 'CONTAINER_SEARCHED')).toHaveLength(1);
    const spilled = dropped();
    expect(spilled).toBeGreaterThan(0);
    // Trying again after it is done changes nothing.
    expect(begin('a')).toEqual({ ok: false, reason: 'DEPLETED' });
    expect(begin('b')).toEqual({ ok: false, reason: 'DEPLETED' });
    for (let i = 0; i < 30; i++) sim.tickOnce();
    expect(dropped()).toBe(spilled);
  });

  it('frees the container for the next player when the first one stops', () => {
    const { sim, b, begin } = pair();
    expect(begin('a')).toEqual({ ok: true });
    sim.handleIntent('a', { type: 'CANCEL_INTERACTION' });
    expect(begin('b')).toEqual({ ok: true });
    for (let i = 0; i < 10; i++) sim.tickOnce();
    expect(ofType(sim.events.drain(), 'CONTAINER_SEARCHED').map((e) => e.entityId)).toEqual([b]);
  });

  it('stops the search when the player walks away, and keeps the loot inside', () => {
    const { sim, act, ticks, items } = setup();
    act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } });
    ticks(3);
    sim.applyInput('p1', {
      seq: 1,
      tick: sim.tick + 1,
      moveX: 1,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
    });
    ticks(10);
    const ended = ofType(sim.events.drain(), 'INTERACTION_ENDED');
    expect(ended).toEqual([expect.objectContaining({ outcome: 'INTERRUPTED', reason: 'MOVED' })]);
    expect(items()).toEqual([]);
    expect(sim.getContainer(0)?.searched).toBe(false);
  });

  it('stops the search when the player is hit', () => {
    const { sim, eid, act, ticks, items } = setup();
    const at = sim.getPlayerMotion('p1')!;
    const foe = sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: at.x, y: at.y, z: at.z + 1.2 },
      yaw: 0,
      healthMax: 50,
    });
    act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } });
    sim.setCombatantControl(foe, { buttons: INPUT_BUTTON.ATTACK_LIGHT, yaw: 0 });
    ticks(1);
    sim.setCombatantControl(foe, { buttons: 0, yaw: 0 });
    ticks(12);
    const events = sim.events.drain();
    expect(ofType(events, 'ENTITY_DAMAGED')).toEqual([expect.objectContaining({ entityId: eid })]);
    expect(ofType(events, 'INTERACTION_ENDED')).toEqual([
      expect.objectContaining({ outcome: 'INTERRUPTED', reason: 'DAMAGED' }),
    ]);
    expect(items()).toEqual([]);
    expect(sim.getContainer(0)?.searched).toBe(false);
  });

  it('never rots what a player dropped', () => {
    const { sim, act, ticks, items } = setup('keep', 1);
    sim.giveItem('p1', 'item.wood', 2);
    const stack = sim.getInventory('p1')!.slots.find((s) => s?.itemId === 'item.wood')!;
    expect(act({ type: 'DROP_ITEM', itemInstanceId: stack.instanceId, count: 2 })).toEqual({
      ok: true,
    });
    ticks(100);
    expect(items().map((i) => i.itemId)).toEqual(['item.wood']);
  });
});

describe('enemy drops', () => {
  const { ATTACK_LIGHT } = INPUT_BUTTON;

  function arena(lootTable?: string) {
    const sim = createSim({ seed: 'drops', mode: 'MULTIPLAYER', content: CONTENT });
    sim.addPlayer('p', { displayName: 'P' });
    let seq = 0;
    const step = (buttons = 0) => {
      sim.applyInput('p', {
        seq: ++seq,
        tick: sim.tick + 1,
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons,
      });
      sim.tickOnce();
    };
    for (let i = 0; i < 10; i++) step();
    const at = sim.getPlayerMotion('p')!;
    const enemy = sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: at.x, y: 0, z: at.z - 1.2 },
      yaw: Math.PI,
      healthMax: 2,
      ...(lootTable === undefined ? {} : { lootTable }),
    });
    sim.events.drain();
    step(ATTACK_LIGHT);
    for (let t = 0; t < 10; t++) step();
    return { sim, enemy };
  }

  it('drops its loot table where it falls, once', () => {
    const { sim, enemy } = arena('loot-table.test-box');
    const events = sim.events.drain();
    expect(ofType(events, 'ENTITY_DEFEATED')).toHaveLength(1);
    expect(ofType(events, 'LOOT_DROPPED')).toEqual([
      expect.objectContaining({
        entityId: enemy,
        items: [
          { itemId: 'item.wood', count: 3 },
          { itemId: 'item.stone', count: 2 },
        ],
      }),
    ]);
    const dropped = Object.values(sim.snapshot().entities).filter((e) => e.item);
    expect(dropped).toHaveLength(2);
  });

  it('drops nothing without a loot table', () => {
    const { sim } = arena();
    const events = sim.events.drain();
    expect(ofType(events, 'ENTITY_DEFEATED')).toHaveLength(1);
    expect(ofType(events, 'LOOT_DROPPED')).toEqual([]);
  });

  it('gives each new game its own loot in the same world: the loot seed, not the world seed', () => {
    const rolls = (lootSeed?: string) => {
      const sim = createSim({
        seed: 'one-world',
        mode: 'SINGLE_PLAYER',
        content: CONTENT,
        ...(lootSeed === undefined ? {} : { lootSeed }),
      });
      const c = sim.lootContextAt({ x: 0, y: 0, z: 0 });
      return {
        lootSeed: sim.lootSeed,
        items: Array.from({ length: 12 }, (_, i) =>
          sim.rollLoot('loot-table.supply-crate', c, `crate-${i}`),
        ),
      };
    };
    const a = rolls('game-a');
    expect(a.lootSeed).toBe('game-a'); // kept with the game, for saves
    expect(rolls('game-a').items).toEqual(a.items); // same game: same loot
    expect(rolls('game-b').items).not.toEqual(a.items); // new game: different loot
    expect(rolls().lootSeed).toBe('one-world'); // without one, the world seed
    // A client knows the world seed; that alone doesn't tell it what a game's containers hold.
    expect(rolls().items).not.toEqual(a.items);
  });

  it('never sends the loot seed: not in a snapshot, a sync or any event', () => {
    const sim = createSim({
      seed: 'one-world',
      mode: 'SINGLE_PLAYER',
      content: CONTENT,
      lootSeed: 'secret-loot-seed',
    });
    sim.addPlayer('p1', { displayName: 'P1' });
    for (let i = 0; i < 40; i++) sim.tickOnce();
    const sent = JSON.stringify([sim.snapshot(), sim.containerSync(), sim.events.drain()]);
    expect(sent).not.toContain('secret-loot-seed');
  });

  it('rolls any table on demand, reproducibly, for other features (crafting, rewards)', () => {
    const { sim } = arena();
    const c = sim.lootContextAt({ x: 0, y: 0, z: 0 });
    expect(c).toMatchObject({ ring: 1, phase: sim.snapshot().phase, mark: 0 });
    expect(sim.rollLoot('loot-table.supply-crate', c, 'x')).toEqual(
      sim.rollLoot('loot-table.supply-crate', c, 'x'),
    );
  });
});
