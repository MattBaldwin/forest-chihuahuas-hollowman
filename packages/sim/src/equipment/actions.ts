import type { StatModifier } from '@fch/content';
import {
  VISIBLE_EQUIPMENT_SLOTS,
  type CharacterStatsState,
  type EquipmentChangeReason,
  type EquipmentState,
  type InventoryChangeReason,
  type InventoryState,
  type SimEvent,
  type VisibleEquipment,
  type WornPiece,
} from '@fch/protocol';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { InstanceIdAllocator } from '../inventory/inventory';
import {
  cloneEquipment,
  createEquipment,
  equipItem,
  parseSlot,
  refuseEquip,
  unequipItem,
  type EquipmentResult,
  type GearLookup,
} from './equipment';
import { aggregateStats, type CharacterStats, type StatItemLookup, type StatRules } from './stats';

/** Modifiers an entity gets from something other than its equipment (chihuahua passives, ...). */
export type ModifierSource = (eid: number) => readonly StatModifier[];

export interface EquipmentDeps {
  readonly c: Components;
  readonly events: EventBus;
  readonly tick: () => number;
  readonly gear: GearLookup;
  readonly statItems: StatItemLookup;
  readonly statRules: StatRules;
  readonly nextInstanceId: InstanceIdAllocator;
  /** Announces an inventory change (the inventory feature's own `INVENTORY_CHANGED`). */
  readonly inventoryChanged: (eid: number, reason: InventoryChangeReason) => void;
  /** Extra modifier sources; later features add theirs here. */
  readonly modifierSources?: readonly ModifierSource[];
}

export interface EquipmentActions {
  /** Give the entity empty equipment and its base stats (no event: it is new). */
  init(eid: number): void;
  /**
   * Take off everything the entity wears, without putting it in the inventory (a player who bled
   * out, #42: it stays behind). Announced as `LEFT_BEHIND`. Returns what was worn.
   */
  strip(eid: number): { itemId: string; count: number; slot: WornPiece['slot'] }[];
  /**
   * Put pieces back on from the inventory (a player taking back their own pack, #42), each into its
   * slot only when that slot is empty, the piece fits it, and putting it on moves nothing else off
   * (a two-handed piece needs the off hand free too). Announced once, as `EQUIPPED`. Returns how
   * many went on; the rest stay in the inventory.
   */
  wearBack(eid: number, pieces: readonly WornPiece[]): number;
  /** A copy of the entity's equipment, or undefined if it has none. */
  get(eid: number): EquipmentState | undefined;
  /** A copy of the entity's current stats, or undefined if it has none. */
  stats(eid: number): CharacterStats | undefined;
  /**
   * Recompute the entity's stats from equipment and every modifier source. Runs after each
   * equipment change; a feature whose modifiers change (a chihuahua joins the party) calls it.
   * Emits `EQUIPMENT_CHANGED` (reason `STATS`) only when a stat actually changed.
   */
  refreshStats(eid: number): void;
  /** The visible slots' item ids for the snapshot, or undefined when none are filled. */
  visible(eid: number): VisibleEquipment | undefined;
  /**
   * Make the entity's equipment `state` and its stats `stats` (or recompute them), without an
   * event or any inventory change. Client-side prediction only: it mirrors the authority.
   */
  mirror(eid: number, state: EquipmentState, stats?: CharacterStatsState): void;
  /** A `SYNC` event with the entity's full equipment and stats, not emitted. */
  sync(eid: number): SimEvent | undefined;
  readonly intents: IntentHandlers;
}

const isIndex = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/**
 * The authoritative equipment: equip and unequip intents, stat recomputation, and the private
 * `EQUIPMENT_CHANGED` event to the wearer.
 */
export function createEquipmentActions(deps: EquipmentDeps): EquipmentActions {
  const { c, events } = deps;
  const { Equipment, Inventory } = c;

  const compute = (eid: number): CharacterStats => {
    const extra: StatModifier[] = [];
    for (const source of deps.modifierSources ?? []) extra.push(...source(eid));
    return aggregateStats(
      Equipment.state[eid] as EquipmentState,
      deps.statItems,
      deps.statRules,
      extra,
    );
  };

  const equipmentEvent = (
    eid: number,
    reason: EquipmentChangeReason,
  ): Extract<SimEvent, { type: 'EQUIPMENT_CHANGED' }> => {
    const owner = c.Player.playerId[eid];
    return {
      type: 'EQUIPMENT_CHANGED',
      tick: deps.tick(),
      ...(owner === undefined ? {} : { audience: owner }),
      entityId: eid,
      reason,
      equipment: cloneEquipment(Equipment.state[eid] as EquipmentState),
      stats: { ...(Equipment.stats[eid] as CharacterStats) },
    };
  };

  const sameStats = (a: CharacterStats | undefined, b: CharacterStats): boolean =>
    a !== undefined &&
    Object.keys(b).every((k) => a[k as keyof CharacterStats] === b[k as keyof CharacterStats]);

  const changed = (eid: number, reason: 'EQUIPPED' | 'UNEQUIPPED'): void => {
    Equipment.stats[eid] = compute(eid);
    deps.inventoryChanged(eid, reason);
    events.emit(equipmentEvent(eid, reason));
  };

  const withGear =
    <A extends unknown[]>(
      fn: (eid: number, inv: InventoryState, eq: EquipmentState, ...args: A) => IntentOutcome,
    ) =>
    (eid: number, ...args: A): IntentOutcome => {
      const inv = Inventory.state[eid];
      const eq = Equipment.state[eid];
      return inv && eq ? fn(eid, inv, eq, ...args) : refuseEquip('NOT_IN_GAME');
    };

  const done = (eid: number, result: EquipmentResult, reason: 'EQUIPPED' | 'UNEQUIPPED') => {
    if (result.ok) changed(eid, reason);
    return result;
  };

  const intents: IntentHandlers = {
    EQUIP: withGear((eid, inv, eq, intent) => {
      const { itemInstanceId } = intent;
      if (!isIndex(itemInstanceId)) return refuseEquip('INVALID_INTENT');
      const slot = parseSlot(intent.slot);
      if (!slot) return refuseEquip('INVALID_SLOT');
      const result = equipItem(inv, eq, itemInstanceId, slot, deps.gear, deps.nextInstanceId);
      return done(eid, result, 'EQUIPPED');
    }),

    UNEQUIP: withGear((eid, inv, eq, intent) => {
      const slot = parseSlot(intent.slot);
      if (!slot) return refuseEquip('INVALID_SLOT');
      return done(eid, unequipItem(inv, eq, slot, deps.gear), 'UNEQUIPPED');
    }),
  };

  return {
    init(eid) {
      Equipment.state[eid] = createEquipment();
      Equipment.stats[eid] = compute(eid);
    },
    get(eid) {
      const eq = Equipment.state[eid];
      return eq && cloneEquipment(eq);
    },
    strip(eid) {
      const eq = Equipment.state[eid];
      if (!eq) return [];
      const out: { itemId: string; count: number; slot: WornPiece['slot'] }[] = [];
      for (const slot of Object.keys(eq) as (keyof EquipmentState)[]) {
        const stack = eq[slot];
        if (!stack) continue;
        out.push({ itemId: stack.itemId, count: stack.count, slot });
        eq[slot] = null;
      }
      if (out.length > 0) {
        Equipment.stats[eid] = compute(eid);
        events.emit(equipmentEvent(eid, 'LEFT_BEHIND'));
      }
      return out;
    },
    wearBack(eid, pieces) {
      const inv = Inventory.state[eid];
      const eq = Equipment.state[eid];
      if (!inv || !eq) return 0;
      let on = 0;
      for (const { slot, itemId } of pieces) {
        if (eq[slot]) continue;
        const def = deps.gear(itemId);
        if (def?.twoHanded && slot === 'MAIN_HAND' && eq.OFF_HAND) continue;
        const main = eq.MAIN_HAND;
        if (slot === 'OFF_HAND' && main && deps.gear(main.itemId)?.twoHanded) continue;
        const stack = inv.slots.find((s) => s !== null && s.itemId === itemId);
        if (!stack) continue;
        // Refused when it does not fit the slot (its kind, or who may wear it).
        if (equipItem(inv, eq, stack.instanceId, slot, deps.gear, deps.nextInstanceId).ok) on++;
      }
      if (on > 0) changed(eid, 'EQUIPPED');
      return on;
    },
    stats(eid) {
      const s = Equipment.stats[eid];
      return s && { ...s };
    },
    refreshStats(eid) {
      if (!Equipment.state[eid]) return;
      const next = compute(eid);
      if (sameStats(Equipment.stats[eid], next)) return;
      Equipment.stats[eid] = next;
      events.emit(equipmentEvent(eid, 'STATS'));
    },
    visible(eid) {
      const eq = Equipment.state[eid];
      if (!eq) return undefined;
      let out: VisibleEquipment | undefined;
      for (const slot of VISIBLE_EQUIPMENT_SLOTS) {
        const s = eq[slot];
        if (s) (out ??= {})[slot] = s.itemId;
      }
      return out;
    },
    mirror(eid, state, stats) {
      if (!Equipment.state[eid]) return;
      Equipment.state[eid] = cloneEquipment(state);
      const computed = compute(eid);
      if (stats) {
        // The authority's numbers win (they include modifier sources the mirror does not know).
        for (const key of Object.keys(computed) as (keyof CharacterStats)[]) {
          const value = stats[key];
          if (typeof value === 'number' && Number.isFinite(value)) computed[key] = value;
        }
      }
      Equipment.stats[eid] = computed;
    },
    sync(eid) {
      return Equipment.state[eid] ? equipmentEvent(eid, 'SYNC') : undefined;
    },
    intents,
  };
}
