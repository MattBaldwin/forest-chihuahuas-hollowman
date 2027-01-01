import {
  ItemType,
  ResourceNodeType,
  type ContentRegistry,
  type ResourceNodeDef,
} from '@fch/content';
import { SERVER_TICK_HZ, type ItemCount, type SimEvent } from '@fch/protocol';
import type { Rng } from '@fch/shared';
import type { ResourceNodeSite } from '@fch/worldgen';
import type { EventBus } from '../events';
import type { BeginResult, InteractionProvider, TargetPlace } from '../interaction/interaction';
import type { GrantResult } from '../inventory/actions';
import type { NodeBodies } from './node-bodies';

export interface ResourceNodeDeps {
  /** The generated world's nodes (`WorldData.resourceNodes`); a node's id is its index. */
  readonly sites: readonly ResourceNodeSite[];
  readonly content: ContentRegistry;
  readonly events: EventBus;
  readonly tick: () => number;
  /** This feature's own seeded stream (yield rolls). */
  readonly rng: Rng;
  /** Item ids held in `eid`'s main hand (tools), if any. */
  readonly mainHand: (eid: number) => string | undefined;
  /** Put items in `eid`'s inventory, dropping what does not fit. */
  readonly grant: (eid: number, items: readonly ItemCount[]) => GrantResult;
  /** What nodes are to walk into (`createNodeBodies`): gone with a spent node, back with it. */
  readonly bodies?: NodeBodies;
  /** The player id that owns `eid` (gather events are private to them). */
  readonly owner: (eid: number) => string | undefined;
}

/** A node's state, for tests, tools and adapters. */
export interface ResourceNodeView {
  node: string;
  ring: number;
  /** Gathers left before it is spent. */
  remaining: number;
  /** The tick it grows back on (spent nodes that respawn), or null. */
  respawnTick: number | null;
}

export interface ResourceNodes extends InteractionProvider {
  view(id: number): ResourceNodeView | undefined;
  /** Every depleted node, as a `full` `RESOURCE_NODES_CHANGED` (not emitted; for join). */
  sync(): SimEvent;
  /** The yield one gather of node `id` would give, for a given roll stream (tests, balance). */
  roll(id: number, rng: Rng): ItemCount[];
}

/**
 * What one gather yields: each line that is open in this ring and passes its chance gives a
 * count in its range, scaled by the node's richness for the ring (rounded up or down at random,
 * so the average is exact). Lines for the same item are merged.
 */
export function rollYield(def: ResourceNodeDef, ring: number, rng: Rng): ItemCount[] {
  const scale = 1 + def.richness * Math.max(0, ring - 1);
  const out = new Map<string, number>();
  for (const line of def.yields) {
    if (ring < line.minRing) continue;
    if (line.chance < 1 && rng.next() >= line.chance) continue;
    const base = rng.int(line.count[0], line.count[1]);
    const count = Math.floor(base * scale + rng.next());
    if (count > 0) out.set(line.item, (out.get(line.item) ?? 0) + count);
  }
  return [...out].map(([itemId, count]) => ({ itemId, count }));
}

/**
 * Resource nodes as an interaction provider (#34). Gather rules come from each node's
 * `resource-node` content: channel time, tool, yields, uses and respawn. Nothing here depends on
 * which node it is.
 */
export function createResourceNodes(deps: ResourceNodeDeps): ResourceNodes {
  const { sites, content, events } = deps;
  const defs = sites.map((s) => content.get(ResourceNodeType, s.node));
  const remaining = Int16Array.from(defs, (d) => d?.uses ?? 0);
  /** Spent nodes waiting to grow back: id → tick. */
  const respawns = new Map<number, number>();

  const site = (id: number): ResourceNodeSite | undefined =>
    Number.isSafeInteger(id) ? sites[id] : undefined;

  function toolHeld(eid: number, kind: string): boolean {
    const held = deps.mainHand(eid);
    if (held === undefined) return false;
    const kinds: readonly string[] = content.get(ItemType, held)?.toolKinds ?? [];
    return kinds.includes(kind);
  }

  function changed(depleted: number[], respawned: number[]): void {
    for (const id of depleted) deps.bodies?.set(id, false);
    for (const id of respawned) deps.bodies?.set(id, true);
    events.emit({ type: 'RESOURCE_NODES_CHANGED', tick: deps.tick(), depleted, respawned });
  }

  return {
    kind: 'RESOURCE_NODE',

    locate(id): TargetPlace | null {
      const s = site(id);
      if (!s || !defs[id]) return null;
      // Worked facing any way within reach (#397: reeds at the heels gave nothing to press); the
      // channel turns the body to it. The client still offers what is faced first.
      return { x: s.x, y: s.y, z: s.z, radius: s.size / 2, anyFacing: true };
    },

    begin(eid, id): BeginResult {
      const def = defs[id];
      if (!def) return { ok: false, reason: 'NO_TARGET' };
      if ((remaining[id] ?? 0) <= 0) return { ok: false, reason: 'DEPLETED' };
      const tool = def.tool;
      const held = tool ? toolHeld(eid, tool.kind) : false;
      if (tool?.required && !held) return { ok: false, reason: 'TOOL_REQUIRED' };
      return { ok: true, seconds: def.gatherSeconds / (held && tool ? tool.speed : 1) };
    },

    blocked(id) {
      return (remaining[id] ?? 0) > 0 ? null : 'DEPLETED';
    },

    complete(eid, id) {
      const def = defs[id] as ResourceNodeDef;
      const s = sites[id] as ResourceNodeSite;
      const items = rollYield(def, s.ring, deps.rng);
      const { added, dropped } = deps.grant(eid, items);
      remaining[id] = (remaining[id] ?? 1) - 1;
      const owner = deps.owner(eid);
      events.emit({
        type: 'RESOURCES_GATHERED',
        tick: deps.tick(),
        ...(owner === undefined ? {} : { audience: owner }),
        entityId: eid,
        nodeId: id,
        items: added,
        dropped,
      });
      if (remaining[id] === 0) {
        if (def.respawn) {
          const ticks = Math.max(1, Math.round(def.respawn.seconds * SERVER_TICK_HZ));
          respawns.set(id, deps.tick() + ticks);
        }
        changed([id], []);
      }
    },

    update(tick) {
      if (respawns.size === 0) return;
      const back: number[] = [];
      for (const [id, at] of respawns) {
        if (at > tick) continue;
        respawns.delete(id);
        remaining[id] = defs[id]?.uses ?? 0;
        back.push(id);
      }
      if (back.length > 0)
        changed(
          [],
          back.sort((a, b) => a - b),
        );
    },

    view(id) {
      const s = site(id);
      if (!s) return undefined;
      return {
        node: s.node,
        ring: s.ring,
        remaining: remaining[id] ?? 0,
        respawnTick: respawns.get(id) ?? null,
      };
    },

    sync() {
      const depleted: number[] = [];
      for (let i = 0; i < remaining.length; i++)
        if (remaining[i] === 0 && defs[i]) depleted.push(i);
      return {
        type: 'RESOURCE_NODES_CHANGED',
        tick: deps.tick(),
        depleted,
        respawned: [],
        full: true,
      };
    },

    roll(id, rng) {
      const def = defs[id];
      const s = site(id);
      return def && s ? rollYield(def, s.ring, rng) : [];
    },
  };
}
