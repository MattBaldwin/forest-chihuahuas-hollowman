import {
  ContainerType,
  ItemType,
  LootTableType,
  RARITIES,
  loadGameContent,
  type ContentRegistry,
} from '@fch/content';
import { INPUT_BUTTON, type Intent, type SimEvent } from '@fch/protocol';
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
        entries: [{ table: 'loot-table.test-inner', weight: 1 }],
      }),
      LootTableType.define({
        id: 'loot-table.test-inner',
        entries: [
          { item: 'item.stone', count: [2, 2], weight: 1 },
          { item: 'item.bone', weight: 1000, minRing: 3 },
        ],
      }),
      LootTableType.define({
        id: 'loot-table.test-nothing',
        rolls: [5, 5],
        entries: [{ nothing: true, weight: 1 }],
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
      { itemId: 'item.wood', count: 3 },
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
  const box = (id = 0): ContainerSite => ({
    id,
    container: 'container.test-box',
    poi: 7,
    part: id,
    x: 2,
    y: 0,
    z: -1.5,
    yaw: 0,
    ring: 1,
    rolls: 1,
  });

  function setup(seed = 'loot', despawnSeconds = 2) {
    const sim = createSim({
      seed,
      mode: 'SINGLE_PLAYER',
      content: CONTENT,
      containers: [box(0)],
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
    for (const i of spilled) {
      const d = Math.hypot(i.x - 2, i.z + 1.5);
      expect(d).toBeGreaterThanOrEqual(DEFAULT_LOOT.scatter.min - 1e-6);
      expect(d).toBeLessThanOrEqual(DEFAULT_LOOT.scatter.max + 1e-6);
    }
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

  it('holds the same loot in the same world, whenever it is opened', () => {
    const a = setup('same');
    a.act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } });
    a.ticks(10);
    const b = setup('same');
    b.ticks(37); // later, after other things drew from the sim's streams
    b.act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } });
    b.ticks(10);
    const strip = (xs: ReturnType<typeof a.items>) => xs.map(({ id: _id, ...rest }) => rest);
    expect(strip(b.items())).toEqual(strip(a.items()));
  });

  it('lets loot rot away if nobody picks it up', () => {
    const { act, ticks, items } = setup('rot', 2);
    act({ type: 'BEGIN_INTERACTION', target: { kind: 'CONTAINER', id: 0 } });
    ticks(10);
    expect(items()).toHaveLength(2);
    ticks(39);
    expect(items()).toHaveLength(2);
    ticks(2);
    expect(items()).toEqual([]);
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

  it('rolls any table on demand, reproducibly, for other features (crafting, rewards)', () => {
    const { sim } = arena();
    const c = sim.lootContextAt({ x: 0, y: 0, z: 0 });
    expect(c).toMatchObject({ ring: 1, phase: sim.snapshot().phase, mark: 0 });
    expect(sim.rollLoot('loot-table.supply-crate', c, 'x')).toEqual(
      sim.rollLoot('loot-table.supply-crate', c, 'x'),
    );
  });
});
