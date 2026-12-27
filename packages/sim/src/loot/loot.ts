import {
  ContainerType,
  ItemType,
  RARITIES,
  ZoneType,
  type ContainerDef,
  type ContentRegistry,
} from '@fch/content';
import {
  SERVER_TICK_HZ,
  type InteractionTarget,
  type ItemCount,
  type Phase,
  type SimEvent,
} from '@fch/protocol';
import type { Rng } from '@fch/shared';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { BeginResult, InteractionProvider, TargetPlace } from '../interaction/interaction';
import type { InventoryActions } from '../inventory/actions';
import type { LootConfig } from './config';
import { createLootRoller, type LootContext, type LootDrop, type LootRoller } from './roll';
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
  /** An opener's Mark multiplier at night outside firelight (#51); 1 if absent. */
  readonly markMultiplier?: (eid: number) => number;
  readonly litThreshold: number;
  /** The zone ring at a point (1 without a world). */
  readonly ringAt: (x: number, z: number) => number;
  readonly groundAt: (x: number, z: number) => number;
  /** The player id that owns `eid` (search events are private to them). */
  readonly owner: (eid: number) => string | undefined;
  /** What `eid` is channelling now, if anything (one searcher per container). */
  readonly channelTarget: (eid: number) => InteractionTarget | undefined;
  /**
   * The farthest a world item's centre can lie from a player (horizontally) and still be picked
   * up. A searched container always leaves its first find this close to whoever searched it
   * (#341), so a search never ends with nothing in reach. Without it, finds land where they fall.
   */
  readonly pickupReach?: number;
}

/** How far inside `pickupReach` the guaranteed find lands, so a small step back still reaches. */
export const REACH_MARGIN = 0.85;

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
  const keepFrom = RARITIES.indexOf(config.keepFrom);
  /** Who is searching each container now (another searcher is refused while they are). */
  const searchers = new Map<number, number>();
  /** Whether a drop rots away: common loot only (see `LootConfig.keepFrom`). */
  const rots = (d: LootDrop): boolean =>
    !d.guaranteed &&
    RARITIES.indexOf(deps.content.get(ItemType, d.itemId)?.rarity ?? 'NORMAL') < keepFrom;
  /** The drops as the events carry them: one count per item. */
  const counts = (drops: readonly LootDrop[]): ItemCount[] => {
    const out = new Map<string, number>();
    for (const d of drops) out.set(d.itemId, (out.get(d.itemId) ?? 0) + d.count);
    return [...out].map(([itemId, count]) => ({ itemId, count }));
  };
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

  /**
   * Lay `items` on the ground around `p`; common ones rot away later. With `toward` (the angle to
   * the searcher, as `atan2(dx, dz)`), they land beside the container, alternating between its two
   * sides off the line to the searcher (`containerSpill`); without, all the way round (a body).
   */
  function spill(
    p: { x: number; y: number; z: number },
    items: LootDrop[],
    rng: Rng,
    toward?: number,
    searcher?: { x: number; z: number },
  ): void {
    const start = rng.next() * Math.PI * 2;
    items.forEach((drop, i) => {
      const { itemId, count } = drop;
      const until = rots(drop) ? deps.tick() + despawnTicks : undefined;
      let a: number;
      let d: number;
      if (toward === undefined) {
        a = start + (i * Math.PI * 2) / Math.max(3, items.length);
        d = config.scatter.min + rng.next() * (config.scatter.max - config.scatter.min);
      } else {
        // Left and right in turn; the finds on one side spread evenly across its arc.
        const { side, spread, distance } = config.containerSpill;
        const sign = i % 2 === 0 ? 1 : -1;
        const onSide = Math.ceil((items.length - (i % 2)) / 2);
        const k = Math.floor(i / 2);
        const t = onSide > 1 ? (k / (onSide - 1)) * 2 - 1 : (rng.next() - 0.5) * 0.5;
        a = toward + (sign * (side + t * spread) * Math.PI) / 180;
        d = distance.min + rng.next() * (distance.max - distance.min);
      }
      let x = p.x + Math.sin(a) * d;
      let z = p.z + Math.cos(a) * d;
      if (i === 0 && searcher && deps.pickupReach !== undefined) {
        // The first find lands within reach: pulled toward the searcher if it fell too far.
        const max = deps.pickupReach * REACH_MARGIN;
        const far = Math.hypot(x - searcher.x, z - searcher.z);
        if (far > max) {
          x = searcher.x + ((x - searcher.x) * max) / far;
          z = searcher.z + ((z - searcher.z) * max) / far;
        }
      }
      const yaw = rng.next() * Math.PI * 2;
      const eid = inventory.spawnAt({ x, y: deps.groundAt(x, z), z, yaw }, itemId, count, until);
      if (until !== undefined) rotting.set(eid, until);
    });
  }

  function drop(tableId: string, p: { x: number; y: number; z: number }, rng?: Rng): ItemCount[] {
    const stream = rng ?? deps.rng.fork(`drop:${deps.tick()}:${dropCount++}`);
    const items = roller.roll(tableId, contextAt(p), stream);
    spill(p, items, stream);
    return counts(items);
  }

  const provider: InteractionProvider = {
    kind: 'CONTAINER',

    locate(id): TargetPlace | null {
      const s = site(id);
      if (!s || !defs[id]) return null;
      return { x: s.x, y: s.y, z: s.z, radius: 0.35 };
    },

    begin(eid, id): BeginResult {
      const def = defs[id];
      if (!def) return { ok: false, reason: 'NO_TARGET' };
      if (searched[id]) return { ok: false, reason: 'DEPLETED' };
      const other = searchers.get(id);
      if (other !== undefined && other !== eid) {
        const on = deps.channelTarget(other);
        if (on?.kind === 'CONTAINER' && on.id === id) return { ok: false, reason: 'IN_USE' };
      }
      searchers.set(id, eid);
      return { ok: true, seconds: def.searchSeconds };
    },

    blocked(id) {
      return searched[id] ? 'DEPLETED' : null;
    },

    complete(eid, id) {
      const s = sites[id] as ContainerSite;
      const def = defs[id] as ContainerDef;
      // Seeded by its place and the game's loot seed: whoever opens it, and whenever, rolls the
      // same stream. What it holds still depends on the roll's context (the phase and the light
      // where it stands, the ring), as for any loot.
      const rng = deps.rng.fork(`container:${s.poi}:${s.part}`);
      // The opener's Mark makes rarer finds likelier at night outside firelight (#51).
      const ctx = { ...contextAt(s), markMultiplier: deps.markMultiplier?.(eid) ?? 1 };
      // Rolled only now, on the authority: no client learns what is inside before the search.
      const merged = new Map<string, LootDrop>();
      for (let r = 0; r < s.rolls; r++) {
        for (const d of roller.roll(def.table, ctx, rng)) {
          const key = d.guaranteed ? `${d.itemId}|g` : d.itemId;
          const had = merged.get(key);
          if (had) had.count += d.count;
          else merged.set(key, { ...d });
        }
      }
      const drops = [...merged.values()];
      const items = counts(drops);
      searched[id] = 1;
      searchers.delete(id);
      // Toward whoever searched, so the finds land in their view, the first within their reach.
      const who = { x: c.Transform.x[eid] ?? s.x, z: c.Transform.z[eid] ?? s.z };
      const toward = Math.atan2(who.x - s.x, who.z - s.z);
      spill(s, drops, rng, toward, who);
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
      return {
        type: 'CONTAINERS_CHANGED',
        tick: deps.tick(),
        searched: all,
        full: true,
        count: sites.length,
      };
    },
  };
}
