import type { DeathRulesDef } from '@fch/content';
import {
  SERVER_TICK_HZ,
  type DownedState,
  type ItemCount,
  type PackState,
  type WornPiece,
  type RespawnReason,
  type SimEvent,
} from '@fch/protocol';
import { addComponent, addEntity, removeEntity, type World } from 'bitecs';
import { idleCombat } from '../combat/combat';
import type { Components } from '../components';
import type { EquipmentActions } from '../equipment/actions';
import type { EventBus } from '../events';
import type { InteractionProvider } from '../interaction/interaction';
import type { InventoryActions } from '../inventory/actions';
import type { PhaseClock } from '../phase/clock';

/** How big a downed player and a pack are for reach (from their edge), metres. */
const DOWNED_RADIUS = 0.4;
const PACK_RADIUS = 0.35;
/** A pack is put down where a player could stand: no deeper water than this, metres. */
const PACK_MAX_WATER = 0.3;

export interface DownedDeps {
  readonly world: World;
  readonly c: Components;
  readonly events: EventBus;
  readonly tick: () => number;
  /** Sim time, milliseconds (for running the clock on to dawn). */
  readonly nowMs: () => number;
  /** Single player: nobody can revive, and nobody else can be down for a wipe. */
  readonly alone: boolean;
  readonly rules: DeathRulesDef;
  readonly clock: PhaseClock;
  readonly inventory: InventoryActions;
  readonly equipment: EquipmentActions;
  /** Give a player what every player starts out with (a respawn gets what a new game gets). */
  readonly startOut: (eid: number) => void;
  /** Seconds a pack takes to pick up. */
  readonly packSeconds: number;
  /** Every player in the sim, entity ids. */
  readonly players: () => Iterable<number>;
  /** Where a player respawns at camp (feet). */
  readonly respawnPoint: (eid: number) => { x: number; y: number; z: number };
  /** Put a player's capsule at `feet` (a teleport). */
  readonly place: (eid: number, feet: { x: number; y: number; z: number }) => void;
  /** Ground height at a point, or null off the world. */
  readonly groundAt: (x: number, z: number) => number | null;
  /** Water depth at a point (0 on dry ground); absent without a generated world. */
  readonly waterDepthAt?: (x: number, z: number) => number;
}

export interface DownedRules {
  /** Whether `eid` is a downed player. */
  isDowned(eid: number): boolean;
  /** What everyone sees of a downed player, or undefined if they are up. */
  stateOf(eid: number): DownedState | undefined;
  /** A blow landed on downed `eid`: their bleed-out comes closer. */
  hit(eid: number): void;
  /** Once a tick, after combat: who went down, bleed-outs, wipes, packs opening at dawn. */
  update(tick: number, tickEvents: readonly SimEvent[]): void;
  /** A player is leaving the sim: forget them (their pack, if any, stays). */
  forget(eid: number): void;
  /** Every pack as `PACK_CHANGED` (`SYNC`) events, for an arriving player. Not emitted. */
  sync(tick: number): SimEvent[];
  /** A copy of a pack, or undefined. */
  pack(packId: number): PackState | undefined;
  /** Every pack lying in the world. */
  packs(): PackState[];
  readonly reviveProvider: InteractionProvider;
  readonly packProvider: InteractionProvider;
}

interface Down {
  endsTick: number;
  alone: boolean;
  /** The countdown's full length when they went down, ticks. */
  length: number;
}

const ticksIn = (seconds: number) => Math.max(1, Math.round(seconds * SERVER_TICK_HZ));

/** Merge counts of the same item, keeping first-seen order. */
function merge(lists: readonly ItemCount[][]): ItemCount[] {
  const out = new Map<string, number>();
  for (const list of lists) {
    for (const { itemId, count } of list) out.set(itemId, (out.get(itemId) ?? 0) + count);
  }
  return [...out].map(([itemId, count]) => ({ itemId, count }));
}

/**
 * Downed, revive, death and respawn (#42; bible → Downed and death, owner decision 2026-12-24).
 *
 * - At 0 health a player is down (combat action `DEFEATED`, which already stops them acting and
 *   lets them crawl). A blow on them takes `hitSeconds` off their bleed-out.
 * - A teammate who holds Interact on them for `reviveSeconds` gets them up with
 *   `reviveHealthShare` of their health and every one of their things.
 * - Bled out, they respawn at camp at once. Their equipped gear and carried items stay where they
 *   fell, in one pack (`loss: DROPPED`), less whatever the respawn kit gives back, so taking the
 *   pack back never doubles it. Only they may take it until the next dawn, then teammates too.
 *   Taking back their own, what they wore goes back on where it was, when that slot is empty and
 *   it fits; the rest goes in their inventory.
 * - When every connected player is down at once (multiplayer), the clock runs on to dawn, and
 *   everyone down respawns at camp with the same loss.
 * - Alone (single player) nobody can revive: after `aloneBleedOutSeconds` they respawn at camp
 *   with the same loss. Nothing here ever deletes or resets a save.
 */
export function createDownedRules(deps: DownedDeps): DownedRules {
  const { c, events, rules, inventory, equipment } = deps;
  const { Transform, Velocity, Health, Stamina, Combat, Player, CharacterBody } = c;
  const downs = new Map<number, Down>();
  const packs = new Map<number, PackState>();
  /** When the wipe happens, once every connected player is down (null: not all are). */
  let wipeAt: number | null = null;

  const playerId = (eid: number) => Player.playerId[eid];
  const isPlayer = (eid: number) => playerId(eid) !== undefined;

  function goDown(eid: number, tick: number): void {
    const alone = deps.alone;
    const length = ticksIn(alone ? rules.aloneBleedOutSeconds : rules.bleedOutSeconds);
    const down: Down = { endsTick: tick + length, alone, length };
    downs.set(eid, down);
    announce(eid, down, 'DOWNED', tick);
  }

  function announce(eid: number, down: Down, reason: 'DOWNED' | 'HIT', tick: number): void {
    events.emit({
      type: 'PLAYER_DOWNED',
      tick,
      entityId: eid,
      playerId: playerId(eid) as string,
      reason,
      bleedOutEndsTick: down.endsTick,
      alone: down.alone,
    });
  }

  function revive(eid: number, reviverId: number | null): void {
    if (!downs.delete(eid)) return;
    const max = Health.max[eid] as number;
    Health.current[eid] = Math.max(1, max * rules.reviveHealthShare);
    Combat.state[eid] = idleCombat();
    Combat.struck[eid] = [];
    events.emit({
      type: 'PLAYER_REVIVED',
      tick: deps.tick(),
      entityId: eid,
      reviverId,
      health: Health.current[eid] as number,
    });
  }

  /** Take the player's things off them; drop them in one pack. Returns its entity, or null. */
  function leaveBehind(eid: number): number | null {
    const worn = equipment.strip(eid);
    const carried = inventory.empty(eid, 'LEFT_BEHIND');
    // The respawn kit comes back with them: never leave it in the pack as well.
    const kit = new Map(rules.respawnKit.map((k) => [k.item as string, k.count]));
    const items = merge([worn, carried]).flatMap(({ itemId, count }) => {
      const keep = count - (kit.get(itemId) ?? 0);
      return keep > 0 ? [{ itemId, count: keep }] : [];
    });
    if (items.length === 0 || rules.loss === 'LOST') return null;
    // Where each piece in the pack was worn (what the respawn kit gave back is not in it).
    const left = new Map(items.map((i) => [i.itemId, i.count]));
    const wornPieces: WornPiece[] = [];
    for (const w of worn) {
      const have = left.get(w.itemId) ?? 0;
      if (have < w.count) continue;
      left.set(w.itemId, have - w.count);
      wornPieces.push({ slot: w.slot, itemId: w.itemId });
    }
    const at = packSpot(
      {
        x: Transform.x[eid] as number,
        y: Transform.y[eid] as number,
        z: Transform.z[eid] as number,
      },
      deps.groundAt,
      deps.waterDepthAt,
    );
    const packId = addEntity(deps.world);
    addComponent(deps.world, packId, c.Kind);
    addComponent(deps.world, packId, Transform);
    c.Kind.value[packId] = 'PACK';
    Transform.x[packId] = at.x;
    Transform.y[packId] = at.y;
    Transform.z[packId] = at.z;
    Transform.yaw[packId] = Transform.yaw[eid] ?? 0;
    const pack: PackState = {
      packId,
      ownerId: playerId(eid) as string,
      ownerName: (Player.displayName[eid] as string | undefined) ?? '',
      x: at.x,
      y: at.y,
      z: at.z,
      shared: false,
      items,
      ...(wornPieces.length > 0 ? { worn: wornPieces } : {}),
    };
    packs.set(packId, pack);
    events.emit({
      type: 'PACK_CHANGED',
      tick: deps.tick(),
      packId,
      reason: 'DROPPED',
      pack: copyPack(pack),
    });
    return packId;
  }

  function respawn(eid: number, reason: RespawnReason): void {
    downs.delete(eid);
    const packId = leaveBehind(eid);
    const feet = deps.respawnPoint(eid);
    deps.place(eid, feet);
    Velocity.x[eid] = 0;
    Velocity.y[eid] = 0;
    Velocity.z[eid] = 0;
    CharacterBody.grounded[eid] = false;
    Health.current[eid] = Math.max(1, (Health.max[eid] as number) * rules.respawnHealthShare);
    Stamina.current[eid] = Stamina.max[eid] as number;
    Stamina.sinceDrain[eid] = 0;
    Stamina.exhausted[eid] = false;
    Combat.state[eid] = idleCombat();
    Combat.struck[eid] = [];
    deps.startOut(eid);
    const kit = rules.respawnKit.map((k) => ({ itemId: k.item as string, count: k.count }));
    if (kit.length > 0) inventory.grant(eid, kit);
    events.emit({
      type: 'PLAYER_RESPAWNED',
      tick: deps.tick(),
      entityId: eid,
      playerId: playerId(eid) as string,
      reason,
      x: feet.x,
      y: feet.y,
      z: feet.z,
      packId,
    });
  }

  /**
   * Every connected player down at once (multiplayer): after `wipeSeconds`, run on to dawn and
   * respawn everyone who is down.
   */
  function wipeIfAllDown(tick: number): void {
    const connected = [...deps.players()].filter((eid) => Player.connected[eid] === true);
    const allDown =
      !deps.alone &&
      downs.size > 0 &&
      connected.length > 0 &&
      connected.every((eid) => downs.has(eid));
    if (!allDown) {
      wipeAt = null;
      return;
    }
    wipeAt ??= tick + Math.round(rules.wipeSeconds * SERVER_TICK_HZ);
    if (tick < wipeAt) return;
    wipeAt = null;
    const downed = [...downs.keys()];
    events.emit({ type: 'TEAM_WIPED', tick, downed });
    for (const event of deps.clock.skipTo('DAWN', deps.nowMs(), tick)) {
      events.emit(event);
      if (event.to === 'DAWN') shareAll(tick);
    }
    for (const eid of downed) respawn(eid, 'TEAM_WIPE');
  }

  function shareAll(tick: number): void {
    if (!rules.shareAtDawn) return;
    for (const pack of packs.values()) {
      if (pack.shared) continue;
      pack.shared = true;
      events.emit({
        type: 'PACK_CHANGED',
        tick,
        packId: pack.packId,
        reason: 'SHARED',
        pack: copyPack(pack),
      });
    }
  }

  function removePack(packId: number, by: number): void {
    packs.delete(packId);
    for (const field of Object.values(Transform) as unknown[][]) field[packId] = undefined;
    c.Kind.value[packId] = undefined as never;
    removeEntity(deps.world, packId);
    events.emit({
      type: 'PACK_CHANGED',
      tick: deps.tick(),
      packId,
      reason: 'TAKEN',
      pack: null,
      by,
    });
  }

  const reviveProvider: InteractionProvider = {
    kind: 'DOWNED_PLAYER',
    locate(id) {
      if (!downs.has(id)) return null;
      return {
        x: Transform.x[id] as number,
        y: Transform.y[id] as number,
        z: Transform.z[id] as number,
        radius: DOWNED_RADIUS,
        // Lying at one's feet or behind: within reach a teammate is helped whatever the look
        // (#397 blind review).
        anyFacing: true,
      };
    },
    begin(eid, id) {
      if (eid === id || !downs.has(id)) return { ok: false, reason: 'NO_TARGET' };
      return { ok: true, seconds: rules.reviveSeconds };
    },
    blocked: (id) => (downs.has(id) ? null : 'NO_TARGET'),
    complete(eid, id) {
      revive(id, eid);
    },
  };

  const packProvider: InteractionProvider = {
    kind: 'PACK',
    locate(id) {
      const pack = packs.get(id);
      // Taken whatever the look, within reach (#397 blind review): it lies on the ground.
      return pack
        ? { x: pack.x, y: pack.y, z: pack.z, radius: PACK_RADIUS, anyFacing: true }
        : null;
    },
    begin(eid, id) {
      const pack = packs.get(id);
      if (!pack) return { ok: false, reason: 'NO_TARGET' };
      if (!pack.shared && pack.ownerId !== playerId(eid)) return { ok: false, reason: 'NOT_YOURS' };
      return { ok: true, seconds: deps.packSeconds };
    },
    blocked: (id) => (packs.has(id) ? null : 'NO_TARGET'),
    complete(eid, id) {
      const pack = packs.get(id);
      if (!pack) return;
      // Taken back by its owner, what they wore goes back on where it was (when that slot is
      // still empty and it fits): in first, so it finds room, then on.
      const worn = pack.ownerId === playerId(eid) ? (pack.worn ?? []) : [];
      let rest = pack.items;
      if (worn.length > 0) {
        const first = merge([worn.map((w) => ({ itemId: w.itemId, count: 1 }))]);
        inventory.grant(eid, first);
        equipment.wearBack(eid, worn);
        const out = new Map(first.map((i) => [i.itemId, i.count]));
        rest = pack.items.flatMap(({ itemId, count }) => {
          const keep = count - (out.get(itemId) ?? 0);
          return keep > 0 ? [{ itemId, count: keep }] : [];
        });
      }
      // Whatever does not fit lands at their feet as loose items.
      inventory.grant(eid, rest);
      removePack(id, eid);
    },
  };

  return {
    isDowned: (eid) => downs.has(eid),
    stateOf(eid) {
      const down = downs.get(eid);
      return (
        down && { bleedOutEndsTick: down.endsTick, alone: down.alone, bleedOutTicks: down.length }
      );
    },
    hit(eid) {
      const down = downs.get(eid);
      if (!down) return;
      const tick = deps.tick();
      down.endsTick = Math.max(tick, down.endsTick - ticksIn(rules.hitSeconds));
      announce(eid, down, 'HIT', tick);
    },
    update(tick, tickEvents) {
      for (const event of tickEvents) {
        if (event.type === 'ENTITY_DEFEATED' && isPlayer(event.entityId)) {
          if (!downs.has(event.entityId)) goDown(event.entityId, tick);
        } else if (event.type === 'PHASE_CHANGED' && event.to === 'DAWN') {
          shareAll(tick);
        }
      }
      for (const eid of [...downs.keys()]) {
        if (!isPlayer(eid)) downs.delete(eid);
      }
      wipeIfAllDown(tick);
      for (const [eid, down] of [...downs]) {
        if (tick >= down.endsTick) respawn(eid, 'BLED_OUT');
      }
    },
    forget(eid) {
      downs.delete(eid);
    },
    sync: (tick) =>
      [...packs.values()].map((pack) => ({
        type: 'PACK_CHANGED' as const,
        tick,
        packId: pack.packId,
        reason: 'SYNC' as const,
        pack: copyPack(pack),
      })),
    pack: (packId) => {
      const pack = packs.get(packId);
      return pack && copyPack(pack);
    },
    packs: () => [...packs.values()].map(copyPack),
    reviveProvider,
    packProvider,
  };
}

/**
 * Where a pack can lie near where its owner fell: there if the ground is dry enough to walk to,
 * else the nearest such point (rings 1 m apart, 12 bearings each, out to 40 m).
 */
export function packSpot(
  at: { x: number; y: number; z: number },
  groundAt: (x: number, z: number) => number | null,
  waterDepthAt?: (x: number, z: number) => number,
): { x: number; y: number; z: number } {
  const dry = (x: number, z: number) =>
    (waterDepthAt?.(x, z) ?? 0) <= PACK_MAX_WATER && groundAt(x, z) !== null;
  if (!dry(at.x, at.z)) {
    for (let r = 1; r <= 40; r++) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const x = at.x + Math.cos(a) * r;
        const z = at.z + Math.sin(a) * r;
        if (dry(x, z)) return { x, y: groundAt(x, z) as number, z };
      }
    }
  }
  return { x: at.x, y: groundAt(at.x, at.z) ?? at.y, z: at.z };
}

function copyPack(pack: PackState): PackState {
  return {
    ...pack,
    items: pack.items.map((i) => ({ ...i })),
    ...(pack.worn ? { worn: pack.worn.map((w) => ({ ...w })) } : {}),
  };
}
