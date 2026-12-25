import { ContainerType, ZoneType, type ContainerDef, type ContentRegistry } from '@fch/content';
import { SERVER_TICK_HZ, type ItemCount, type Phase, type SimEvent } from '@fch/protocol';
import type { Rng } from '@fch/shared';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { BeginResult, InteractionProvider, TargetPlace } from '../interaction/interaction';
import type { InventoryActions } from '../inventory/actions';
import type { LootConfig } from './config';
import { createLootRoller, type LootContext, type LootRoller } from './roll';
import type { ContainerSite } from './sites';

export { containerSites, type ContainerSite } from './sites';

export interface LootDeps {
  readonly c: Components;
  readonly events: EventBus;
  readonly tick: () => number;
  readonly content: ContentRegistry;
  readonly config: LootConfig;
  readonly sites: readonly ContainerSite[];
  /** This feature's seeded stream. Containers fork it by their place, so they roll the same. */
  readonly rng: Rng;
  readonly inventory: InventoryActions;
  readonly phase: () => Phase;
  /** Light level at a point and the level that counts as lit (#32). */
  readonly lightAt: (p: { x: number; y: number; z: number }) => number;
  readonly litThreshold: number;
  /** The zone ring at a point (1 without a world). */
  readonly ringAt: (x: number, z: number) => number;
  readonly groundAt: (x: number, z: number) => number;
  /** The player id that owns `eid` (search events are private to them). */
  readonly owner: (eid: number) => string | undefined;
}

/** A container's state, for tests, tools and adapters. */
export interface ContainerView {
  container: string;
  ring: number;
  searched: boolean;
}

export interface Loot {
  /** Containers as an interaction provider (`CONTAINER`). */
  readonly provider: InteractionProvider;
  readonly roller: LootRoller;
  /** The loot context at a point now (ring, phase, firelight; Mark 0 until #51). */
  contextAt(p: { x: number; y: number; z: number }): LootContext;
  /**
   * Roll `tableId` at `p` and spill the finds around it as world items that rot away. Returns
   * what landed. The enemy-drop hook and anything else that leaves loot in the world uses it.
   */
  drop(tableId: string, p: { x: number; y: number; z: number }, rng?: Rng): ItemCount[];
  view(id: number): ContainerView | undefined;
  /** Every searched container as a `full` `CONTAINERS_CHANGED` (not emitted; for join). */
  sync(): SimEvent;
}

/**
 * Loot in the world (#37): containers at points of interest, the drops of defeated fighters that
 * carry a `lootTable`, and the rotting away of loot left on the ground. Data-driven: no table,
 * container or item is known by id here.
 */
export function createLoot(deps: LootDeps): Loot {
  const { c, events, sites, config, inventory } = deps;
  const roller = createLootRoller(deps.content, config);
  const searched = new Uint8Array(sites.length);
  const defs = sites.map((s) => deps.content.get(ContainerType, s.container));
  const zones = new Map(deps.content.all(ZoneType).map((z) => [z.ring, z.id] as const));
  /** World items that rot away, with the tick each was given (guards against reused ids). */
  const rotting = new Map<number, number>();
  /** Fighters defeated this tick that may drop loot (handled in `update`, not in the handler). */
  const fallen: number[] = [];
  const despawnTicks = Math.max(1, Math.round(config.despawnSeconds * SERVER_TICK_HZ));
  let dropCount = 0;

  events.on('ENTITY_DEFEATED', (e) => {
    if (c.CombatProfile.lootTable[e.entityId] !== undefined) fallen.push(e.entityId);
  });

  const site = (id: number): ContainerSite | undefined =>
    Number.isSafeInteger(id) ? sites[id] : undefined;

  function contextAt(p: { x: number; y: number; z: number }): LootContext {
    const ring = deps.ringAt(p.x, p.z);
    const zone = zones.get(ring);
    return {
      ring,
      ...(zone === undefined ? {} : { zone }),
      phase: deps.phase(),
      inLight: deps.lightAt({ x: p.x, y: p.y + 1, z: p.z }) >= deps.litThreshold,
      mark: 0,
    };
  }

  /** Lay `items` on the ground in a ring around `p`, each stack rotting away later. */
  function spill(p: { x: number; y: number; z: number }, items: ItemCount[], rng: Rng): void {
    const until = deps.tick() + despawnTicks;
    const start = rng.next() * Math.PI * 2;
    items.forEach(({ itemId, count }, i) => {
      const a = start + (i * Math.PI * 2) / Math.max(3, items.length);
      const d = config.scatter.min + rng.next() * (config.scatter.max - config.scatter.min);
      const x = p.x + Math.sin(a) * d;
      const z = p.z + Math.cos(a) * d;
      const yaw = rng.next() * Math.PI * 2;
      const eid = inventory.spawnAt({ x, y: deps.groundAt(x, z), z, yaw }, itemId, count, until);
      rotting.set(eid, until);
    });
  }

  function drop(tableId: string, p: { x: number; y: number; z: number }, rng?: Rng): ItemCount[] {
    const stream = rng ?? deps.rng.fork(`drop:${deps.tick()}:${dropCount++}`);
    const items = roller.roll(tableId, contextAt(p), stream);
    spill(p, items, stream);
    return items;
  }

  const provider: InteractionProvider = {
    kind: 'CONTAINER',

    locate(id): TargetPlace | null {
      const s = site(id);
      if (!s || !defs[id]) return null;
      return { x: s.x, y: s.y, z: s.z, radius: 0.35 };
    },

    begin(_eid, id): BeginResult {
      const def = defs[id];
      if (!def) return { ok: false, reason: 'NO_TARGET' };
      if (searched[id]) return { ok: false, reason: 'DEPLETED' };
      return { ok: true, seconds: def.searchSeconds };
    },

    blocked(id) {
      return searched[id] ? 'DEPLETED' : null;
    },

    complete(eid, id) {
      const s = sites[id] as ContainerSite;
      const def = defs[id] as ContainerDef;
      // Seeded by its place, so a world's containers hold the same whoever opens them, and when.
      const rng = deps.rng.fork(`container:${s.poi}:${s.part}`);
      const ctx = contextAt(s);
      const merged = new Map<string, number>();
      for (let r = 0; r < s.rolls; r++) {
        for (const { itemId, count } of roller.roll(def.table, ctx, rng)) {
          merged.set(itemId, (merged.get(itemId) ?? 0) + count);
        }
      }
      const items = [...merged].map(([itemId, count]) => ({ itemId, count }));
      searched[id] = 1;
      spill(s, items, rng);
      const owner = deps.owner(eid);
      events.emit({
        type: 'CONTAINER_SEARCHED',
        tick: deps.tick(),
        ...(owner === undefined ? {} : { audience: owner }),
        entityId: eid,
        containerId: id,
        items,
      });
      events.emit({ type: 'CONTAINERS_CHANGED', tick: deps.tick(), searched: [id] });
    },

    update(tick) {
      while (fallen.length > 0) {
        const eid = fallen.shift() as number;
        const table = c.CombatProfile.lootTable[eid];
        if (table === undefined) continue;
        c.CombatProfile.lootTable[eid] = undefined; // a body drops once
        const at = {
          x: c.Transform.x[eid] ?? 0,
          y: c.Transform.y[eid] ?? 0,
          z: c.Transform.z[eid] ?? 0,
        };
        const items = drop(table, at);
        events.emit({ type: 'LOOT_DROPPED', tick, entityId: eid, items });
      }
      if (rotting.size === 0) return;
      for (const [eid, until] of rotting) {
        if (c.WorldItem.despawnTick[eid] !== until || !inventory.isWorldItem(eid)) {
          rotting.delete(eid); // picked up (and the id maybe reused)
          continue;
        }
        if (until > tick) continue;
        rotting.delete(eid);
        inventory.despawn(eid);
      }
    },
  };

  return {
    provider,
    roller,
    contextAt,
    drop,
    view(id) {
      const s = site(id);
      if (!s) return undefined;
      return { container: s.container, ring: s.ring, searched: searched[id] === 1 };
    },
    sync() {
      const all: number[] = [];
      searched.forEach((v, i) => {
        if (v) all.push(i);
      });
      return { type: 'CONTAINERS_CHANGED', tick: deps.tick(), searched: all, full: true };
    },
  };
}
