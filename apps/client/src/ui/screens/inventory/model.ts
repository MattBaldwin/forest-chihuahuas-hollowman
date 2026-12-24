/**
 * The inventory screen's logic (#36), kept out of React so it can be tested headlessly. Nothing
 * here changes game state: every action becomes an `Intent` for the authority, which decides the
 * outcome (bible Non-Negotiable #3). The checks below only decide what the UI offers and
 * highlights; the authority checks everything again.
 */
import {
  ITEM_STATS,
  ItemType,
  resolveText,
  type ContentRegistry,
  type ItemDef,
  type ItemStat,
  type PlayerEquipSlot,
  type Rarity,
} from '@fch/content';
import {
  PLAYER_EQUIPMENT_SLOTS,
  type CharacterStatsState,
  type EquipmentState,
  type Intent,
  type ItemStackState,
  type PlayerEquipmentSlot,
} from '@fch/protocol';

/** Where a dragged or keyboard-held item came from. `STASH` is the shared camp stash (#38). */
export type ItemSource =
  | { kind: 'INVENTORY'; index: number; stack: ItemStackState }
  | { kind: 'EQUIPMENT'; slot: PlayerEquipmentSlot; stack: ItemStackState }
  | { kind: 'STASH'; index: number; stack: ItemStackState };

/** Where it is put down. `GROUND` drops it into the world. */
export type DropTarget =
  | { kind: 'INVENTORY'; index: number }
  | { kind: 'EQUIPMENT'; slot: PlayerEquipmentSlot }
  | { kind: 'STASH'; index: number }
  | { kind: 'GROUND' };

/** Looks up an item definition by content id. */
export type ItemLookup = (itemId: string) => ItemDef | undefined;

export function itemLookup(content: ContentRegistry): ItemLookup {
  return (itemId) => content.get(ItemType, itemId);
}

/** The item `equipSlot` kind each physical slot takes (both trinket slots take `TRINKET`). */
export const SLOT_KIND: Readonly<Record<PlayerEquipmentSlot, PlayerEquipSlot>> = {
  HEAD: 'HEAD',
  BODY: 'BODY',
  HANDS: 'HANDS',
  FEET: 'FEET',
  MAIN_HAND: 'MAIN_HAND',
  OFF_HAND: 'OFF_HAND',
  TRINKET_1: 'TRINKET',
  TRINKET_2: 'TRINKET',
};

export const SLOT_LABEL: Readonly<Record<PlayerEquipmentSlot, string>> = {
  HEAD: 'Head',
  BODY: 'Body',
  HANDS: 'Hands',
  FEET: 'Feet',
  MAIN_HAND: 'Main hand',
  OFF_HAND: 'Off hand',
  TRINKET_1: 'Trinket',
  TRINKET_2: 'Trinket',
};

export const RARITY_LABEL: Readonly<Record<Rarity, string>> = {
  NORMAL: 'Normal',
  UNCOMMON: 'Uncommon',
  RARE: 'Rare',
  EPIC: 'Epic',
  LEGENDARY: 'Legendary',
};

export const CATEGORY_LABEL: Readonly<Record<ItemDef['category'], string>> = {
  RESOURCE: 'Resource',
  WEAPON: 'Weapon',
  ARMOR: 'Armour',
  TRINKET: 'Trinket',
  CONSUMABLE: 'Consumable',
  CHIHUAHUA_GEAR: 'Chihuahua gear',
  LIGHT: 'Light',
  KEY: 'Key item',
};

export const TIER_LABEL: Readonly<Record<NonNullable<ItemDef['tier']>, string>> = {
  IMPROVISED: 'Improvised',
  CRAFTED: 'Crafted',
  FORGED: 'Forged',
  RELIC: 'Relic',
};

export const USABLE_BY_LABEL: Readonly<Record<ItemDef['usableBy'], string>> = {
  PLAYER: 'You',
  CHIHUAHUA: 'Chihuahuas',
  BOTH: 'You and chihuahuas',
};

/** How each stat is named and shown. Every `ITEM_STATS` value has an entry (type-checked). */
export const STAT_FORMAT: Readonly<
  Record<ItemStat, { label: string; unit: string; digits: number }>
> = {
  DAMAGE: { label: 'Damage', unit: '', digits: 0 },
  ATTACK_SPEED: { label: 'Attack speed', unit: '/s', digits: 1 },
  REACH: { label: 'Reach', unit: ' m', digits: 1 },
  THROW_RANGE: { label: 'Throw range', unit: ' m', digits: 0 },
  ARMOR: { label: 'Armour', unit: '', digits: 0 },
  LIGHT_RADIUS: { label: 'Light radius', unit: ' m', digits: 0 },
  LIGHT_DURATION: { label: 'Burn time', unit: ' s', digits: 0 },
  STAMINA_MAX: { label: 'Max stamina', unit: '', digits: 0 },
  MOVE_SPEED: { label: 'Move speed', unit: '×', digits: 2 },
};

const RESOURCE_LABEL: Readonly<Record<string, string>> = {
  HEALTH: 'health',
  STAMINA: 'stamina',
  LIGHT_CHARGE: 'light charge',
};

export function itemName(def: ItemDef | undefined, itemId: string): string {
  return def ? resolveText(def.name) : itemId;
}

/** A number with at most `digits` decimals, trailing zeros dropped. */
export function formatNumber(value: number, digits: number): string {
  return String(Number(value.toFixed(digits)));
}

export function formatStat(stat: ItemStat, value: number): string {
  const f = STAT_FORMAT[stat];
  return `${formatNumber(value, f.digits)}${f.unit}`;
}

export function formatWeight(kg: number): string {
  return `${formatNumber(kg, kg < 10 ? 2 : 1)} kg`;
}

/** Lines describing what an item does beyond its stats: modifiers, use effects, two hands. */
export function effectLines(def: ItemDef): string[] {
  const out: string[] = [];
  for (const m of def.modifiers) {
    const label = STAT_FORMAT[m.stat].label.toLowerCase();
    if (m.op === 'ADD') {
      out.push(`${m.value >= 0 ? '+' : '−'}${formatNumber(Math.abs(m.value), 2)} ${label}`);
    } else {
      const pct = Math.round((m.value - 1) * 100);
      out.push(`${pct >= 0 ? '+' : '−'}${Math.abs(pct)}% ${label}`);
    }
  }
  for (const effect of def.use?.effects ?? []) {
    out.push(`Use: restores ${formatNumber(effect.amount, 0)} ${RESOURCE_LABEL[effect.resource]}`);
  }
  if (def.twoHanded) out.push('Two-handed: also takes the off hand');
  return out;
}

/** Whether the local player can equip the item at all (gear with a player slot). */
export function isPlayerGear(def: ItemDef | undefined): def is ItemDef & {
  equipSlot: PlayerEquipSlot;
} {
  return (
    def?.equipSlot !== undefined &&
    def.usableBy === 'PLAYER' &&
    (Object.values(SLOT_KIND) as string[]).includes(def.equipSlot)
  );
}

/** Whether the item fits a physical slot (the slot kind matches). */
export function fitsSlot(def: ItemDef | undefined, slot: PlayerEquipmentSlot): boolean {
  return isPlayerGear(def) && def.equipSlot === SLOT_KIND[slot];
}

/** Whether the local player can use the item (it has a use and players may use it). */
export function isUsable(def: ItemDef | undefined): boolean {
  return def?.use !== undefined && def.usableBy !== 'CHIHUAHUA';
}

/**
 * The slot an item would be equipped into by a quick action: its slot kind, and for trinkets
 * the first empty trinket slot (else the first).
 */
export function equipTarget(
  def: ItemDef | undefined,
  equipment: EquipmentState | null,
): PlayerEquipmentSlot | null {
  if (!isPlayerGear(def)) return null;
  const slots = PLAYER_EQUIPMENT_SLOTS.filter((s) => SLOT_KIND[s] === def.equipSlot);
  return slots.find((s) => !equipment?.[s]) ?? slots[0] ?? null;
}

/** A refused drop, explained to the player before anything is sent. */
export type DropResult = { intent: Intent } | { hint: string } | null;

/**
 * The intent for putting `source` down on `target`, a hint when the UI should not offer it, or
 * null when nothing happens (dropped where it came from).
 */
export function intentForDrop(
  source: ItemSource,
  target: DropTarget,
  items: ItemLookup,
): DropResult {
  const def = items(source.stack.itemId);
  const { instanceId, count } = source.stack;
  if (source.kind === 'STASH') {
    if (target.kind === 'STASH') {
      if (target.index === source.index) return null;
      return { intent: { type: 'STASH_MOVE', itemInstanceId: instanceId, toSlot: target.index } };
    }
    if (target.kind === 'INVENTORY') {
      return {
        intent: { type: 'STASH_WITHDRAW', itemInstanceId: instanceId, count, toSlot: target.index },
      };
    }
    return { hint: 'Take it out of the stash first' };
  }
  if (target.kind === 'STASH') {
    if (source.kind === 'EQUIPMENT') return { hint: 'Take it off first' };
    return {
      intent: { type: 'STASH_DEPOSIT', itemInstanceId: instanceId, count, toSlot: target.index },
    };
  }
  if (source.kind === 'INVENTORY') {
    if (target.kind === 'INVENTORY') {
      if (target.index === source.index) return null;
      return {
        intent: {
          type: 'MOVE_ITEM',
          itemInstanceId: source.stack.instanceId,
          toSlot: target.index,
        },
      };
    }
    if (target.kind === 'EQUIPMENT') {
      if (!isPlayerGear(def)) {
        return {
          hint:
            def?.usableBy === 'CHIHUAHUA' ? 'Only a chihuahua can wear that' : "That can't be worn",
        };
      }
      if (!fitsSlot(def, target.slot)) {
        return {
          hint: `That goes in ${SLOT_LABEL[equipTarget(def, null) ?? target.slot].toLowerCase()}`,
        };
      }
      return {
        intent: { type: 'EQUIP', itemInstanceId: source.stack.instanceId, slot: target.slot },
      };
    }
    return {
      intent: {
        type: 'DROP_ITEM',
        itemInstanceId: source.stack.instanceId,
        count: source.stack.count,
      },
    };
  }
  // From equipment.
  if (target.kind === 'INVENTORY') return { intent: { type: 'UNEQUIP', slot: source.slot } };
  if (target.kind === 'EQUIPMENT') {
    return target.slot === source.slot ? null : { hint: 'Take it off first' };
  }
  return { hint: 'Take it off before dropping it' };
}

/** A quick action (right-click menu, detail sheet buttons, keyboard shortcut). */
export interface QuickAction {
  id:
    | 'EQUIP'
    | 'UNEQUIP'
    | 'USE'
    | 'SPLIT'
    | 'DROP_ONE'
    | 'DROP_ALL'
    | 'STORE_ALL'
    | 'STORE_ONE'
    | 'TAKE_ALL'
    | 'TAKE_ONE';
  label: string;
  /** The documented shortcut key, shown next to the label. */
  key: string;
  intent: Intent;
}

/**
 * What can be done with an item, in menu order. With the camp stash open (`stashOpen`), pack
 * items can be stored first; stash items can only be taken.
 */
export function quickActions(
  source: ItemSource,
  items: ItemLookup,
  equipment: EquipmentState | null,
  stashOpen = false,
): QuickAction[] {
  const { stack } = source;
  const def = items(stack.itemId);
  const id = stack.instanceId;
  if (source.kind === 'STASH') {
    const take: QuickAction[] = [
      {
        id: 'TAKE_ALL',
        label: stack.count > 1 ? `Take all ${stack.count}` : 'Take',
        key: 'T',
        intent: { type: 'STASH_WITHDRAW', itemInstanceId: id, count: stack.count },
      },
    ];
    if (stack.count > 1) {
      take.push({
        id: 'TAKE_ONE',
        label: 'Take one',
        key: '⇧T',
        intent: { type: 'STASH_WITHDRAW', itemInstanceId: id, count: 1 },
      });
    }
    return take;
  }
  if (source.kind === 'EQUIPMENT') {
    return [
      { id: 'UNEQUIP', label: 'Unequip', key: 'E', intent: { type: 'UNEQUIP', slot: source.slot } },
    ];
  }
  const out: QuickAction[] = [];
  if (stashOpen) {
    out.push({
      id: 'STORE_ALL',
      label: stack.count > 1 ? `Store all ${stack.count}` : 'Store',
      key: 'T',
      intent: { type: 'STASH_DEPOSIT', itemInstanceId: id, count: stack.count },
    });
    if (stack.count > 1) {
      out.push({
        id: 'STORE_ONE',
        label: 'Store one',
        key: '⇧T',
        intent: { type: 'STASH_DEPOSIT', itemInstanceId: id, count: 1 },
      });
    }
  }
  const slot = equipTarget(def, equipment);
  if (slot) {
    out.push({
      id: 'EQUIP',
      label: equipment?.[slot] ? `Equip (swap ${SLOT_LABEL[slot].toLowerCase()})` : 'Equip',
      key: 'E',
      intent: { type: 'EQUIP', itemInstanceId: stack.instanceId, slot },
    });
  }
  if (isUsable(def)) {
    out.push({
      id: 'USE',
      label: 'Use',
      key: 'U',
      intent: { type: 'USE_ITEM', itemInstanceId: stack.instanceId },
    });
  }
  if (stack.count > 1) {
    out.push({
      id: 'SPLIT',
      label: 'Split stack',
      key: 'S',
      intent: {
        type: 'SPLIT_STACK',
        itemInstanceId: stack.instanceId,
        count: Math.floor(stack.count / 2),
      },
    });
    out.push({
      id: 'DROP_ONE',
      label: 'Drop one',
      key: '⇧X',
      intent: { type: 'DROP_ITEM', itemInstanceId: stack.instanceId, count: 1 },
    });
  }
  out.push({
    id: 'DROP_ALL',
    label: stack.count > 1 ? `Drop all ${stack.count}` : 'Drop',
    key: 'X',
    intent: { type: 'DROP_ITEM', itemInstanceId: stack.instanceId, count: stack.count },
  });
  return out;
}

/** The quick action a shortcut key triggers on the focused item, if any. */
export function actionForKey(
  actions: readonly QuickAction[],
  key: string,
  shift: boolean,
): QuickAction | undefined {
  const k = key.toLowerCase();
  const id: QuickAction['id'] | undefined =
    k === 'e'
      ? actions.some((a) => a.id === 'UNEQUIP')
        ? 'UNEQUIP'
        : 'EQUIP'
      : k === 'u'
        ? 'USE'
        : k === 's'
          ? 'SPLIT'
          : k === 't'
            ? actions.some((a) => a.id.startsWith('TAKE'))
              ? shift
                ? 'TAKE_ONE'
                : 'TAKE_ALL'
              : shift
                ? 'STORE_ONE'
                : 'STORE_ALL'
            : k === 'x' || k === 'delete'
              ? shift
                ? 'DROP_ONE'
                : 'DROP_ALL'
              : undefined;
  return id && actions.find((a) => a.id === id);
}

/** One row of a stat comparison. `delta` is `to - from` (higher is better for every stat). */
export interface ComparisonRow {
  key: string;
  label: string;
  from: string;
  to: string;
  delta: number;
  better: boolean | null;
}

/** An item's contribution per comparable line: its stats, then its modifiers. */
function contributions(
  def: ItemDef | undefined,
): Map<string, { label: string; value: number; show: (v: number) => string }> {
  const out = new Map<string, { label: string; value: number; show: (v: number) => string }>();
  if (!def) return out;
  for (const stat of ITEM_STATS) {
    const value = def.stats[stat];
    if (value !== undefined) {
      out.set(stat, { label: STAT_FORMAT[stat].label, value, show: (v) => formatStat(stat, v) });
    }
  }
  for (const m of def.modifiers) {
    const key = `${m.stat}:${m.op}`;
    const label = STAT_FORMAT[m.stat].label;
    const prev = out.get(key);
    if (m.op === 'ADD') {
      out.set(key, {
        label,
        value: (prev?.value ?? 0) + m.value,
        show: (v) => `${v >= 0 ? '+' : '−'}${formatNumber(Math.abs(v), 2)}`,
      });
    } else {
      // Shown as a percentage bonus; compared as one (1.05 → +5).
      const pct = (m.value - 1) * 100;
      out.set(key, {
        label,
        value: (prev?.value ?? 0) + pct,
        show: (v) => `${v >= 0 ? '+' : '−'}${formatNumber(Math.abs(v), 0)}%`,
      });
    }
  }
  return out;
}

/**
 * Compare an item with what is in the slot it would go into (item numbers, for display only;
 * the authority computes the real stats). Rows cover every stat either item has.
 */
export function compareItems(
  candidate: ItemDef | undefined,
  current: ItemDef | undefined,
): ComparisonRow[] {
  const next = contributions(candidate);
  const now = contributions(current);
  const keys = [...new Set([...now.keys(), ...next.keys()])];
  return keys.map((key) => {
    const a = now.get(key);
    const b = next.get(key);
    const from = a?.value ?? 0;
    const to = b?.value ?? 0;
    const delta = to - from;
    const show = (b ?? a)!.show;
    return {
      key,
      label: (b ?? a)!.label,
      from: a ? show(from) : '—',
      to: b ? show(to) : '—',
      delta,
      better: Math.abs(delta) < 1e-9 ? null : delta > 0,
    };
  });
}

/** What the comparison for an inventory item is against: the slot, and what is in it. */
export interface ComparisonPlan {
  slot: PlayerEquipmentSlot;
  current: ItemStackState | null;
  /** Also comes off: a two-handed candidate clears the off hand; an off-hand item clears a two-hander. */
  alsoRemoved: ItemStackState | null;
}

export function comparisonPlan(
  def: ItemDef | undefined,
  equipment: EquipmentState | null,
  items: ItemLookup,
): ComparisonPlan | null {
  const slot = equipTarget(def, equipment);
  if (!slot || !def) return null;
  const current = equipment?.[slot] ?? null;
  let alsoRemoved: ItemStackState | null = null;
  if (def.twoHanded && slot === 'MAIN_HAND') alsoRemoved = equipment?.OFF_HAND ?? null;
  if (slot === 'OFF_HAND') {
    const main = equipment?.MAIN_HAND ?? null;
    if (main && items(main.itemId)?.twoHanded) alsoRemoved = main;
  }
  return { slot, current, alsoRemoved };
}

/** The wearer stats shown under the paper doll, in `ITEM_STATS` order, with labels. */
export function statSummary(
  stats: CharacterStatsState | null,
): { stat: ItemStat; label: string; value: string }[] {
  if (!stats) return [];
  return ITEM_STATS.filter((s) => stats[s] !== undefined).map((stat) => ({
    stat,
    label: STAT_FORMAT[stat].label,
    value: formatStat(stat, stats[stat] ?? 0),
  }));
}

/** Total carried weight (display only), skipping unknown items. */
export function carriedWeight(
  stacks: readonly (ItemStackState | null)[],
  items: ItemLookup,
): number {
  let kg = 0;
  for (const s of stacks) if (s) kg += (items(s.itemId)?.weight ?? 0) * s.count;
  return kg;
}

// --- Keyboard focus ---------------------------------------------------------------------------

/** A focusable cell: an equipment slot, an inventory slot or a camp stash slot. */
export type CellId =
  | { kind: 'EQUIPMENT'; slot: PlayerEquipmentSlot }
  | { kind: 'INVENTORY'; index: number }
  | { kind: 'STASH'; index: number };

export const GRID_COLUMNS = 5;
/** The camp stash's grid is a column wider than the pack's (#38). */
export const STASH_COLUMNS = 6;

/** The paper doll's slots in its two columns, top to bottom (left column first). */
export const DOLL_COLUMNS: readonly (readonly PlayerEquipmentSlot[])[] = [
  ['HEAD', 'BODY', 'HANDS', 'FEET'],
  ['MAIN_HAND', 'OFF_HAND', 'TRINKET_1', 'TRINKET_2'],
];

/** Cell position on one combined board: doll in columns 0–1, inventory from column 2. */
function position(cell: Exclude<CellId, { kind: 'STASH' }>): { col: number; row: number } {
  if (cell.kind === 'EQUIPMENT') {
    const col = DOLL_COLUMNS.findIndex((c) => c.includes(cell.slot));
    return { col, row: DOLL_COLUMNS[col]!.indexOf(cell.slot) };
  }
  return { col: 2 + (cell.index % GRID_COLUMNS), row: Math.floor(cell.index / GRID_COLUMNS) };
}

function cellAt(col: number, row: number, capacity: number): CellId | null {
  if (col < 0 || row < 0) return null;
  if (col < 2) {
    const slot = DOLL_COLUMNS[col]![row];
    return slot ? { kind: 'EQUIPMENT', slot } : null;
  }
  const c = col - 2;
  if (c >= GRID_COLUMNS) return null;
  const index = row * GRID_COLUMNS + c;
  return index < capacity ? { kind: 'INVENTORY', index } : null;
}

export type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

/**
 * With the camp stash open the board is the pack grid, then the stash grid to its right (the
 * paper doll is not shown). Steps across the seam keep the row, clamped to the other grid.
 */
function moveFocusStash(
  cell: CellId,
  dir: Direction,
  capacity: number,
  stashCapacity: number,
): CellId {
  const grids = [
    { kind: 'INVENTORY' as const, cols: GRID_COLUMNS, size: capacity },
    { kind: 'STASH' as const, cols: STASH_COLUMNS, size: stashCapacity },
  ];
  const g = cell.kind === 'STASH' ? 1 : 0;
  const { kind, cols, size } = grids[g]!;
  const index = cell.kind === 'EQUIPMENT' ? 0 : Math.min(cell.index, Math.max(0, size - 1));
  const col = index % cols;
  const row = Math.floor(index / cols);
  /** Column `c` of row `r` (clamped to the last row) in the other grid. */
  const across = (grid: number, c: number): CellId | null => {
    const other = grids[grid]!;
    if (other.size === 0) return null;
    const rows = Math.ceil(other.size / other.cols);
    const i = Math.min(Math.min(row, rows - 1) * other.cols + c, other.size - 1);
    return { kind: other.kind, index: i };
  };
  let next: CellId | null;
  if (dir === 'UP') next = row > 0 ? { kind, index: index - cols } : null;
  else if (dir === 'DOWN') next = index + cols < size ? { kind, index: index + cols } : null;
  else if (dir === 'LEFT') {
    next = col > 0 ? { kind, index: index - 1 } : g === 1 ? across(0, GRID_COLUMNS - 1) : null;
  } else {
    next =
      col < cols - 1 && index + 1 < size
        ? { kind, index: index + 1 }
        : g === 0
          ? across(1, 0)
          : null;
  }
  return next ?? cell;
}

/**
 * The cell an arrow key moves focus to: one step on the combined board (doll, then grid), with
 * rows clamped when the other side is shorter. Returns the same cell at an edge.
 */
export function moveFocus(
  cell: CellId,
  dir: Direction,
  capacity: number,
  stashCapacity?: number,
): CellId {
  if (stashCapacity !== undefined) return moveFocusStash(cell, dir, capacity, stashCapacity);
  if (cell.kind === 'STASH') return { kind: 'INVENTORY', index: 0 };
  const { col, row } = position(cell);
  const dc = dir === 'LEFT' ? -1 : dir === 'RIGHT' ? 1 : 0;
  const dr = dir === 'UP' ? -1 : dir === 'DOWN' ? 1 : 0;
  const nc = col + dc;
  let nr = row + dr;
  if (dc !== 0) {
    const rows = nc < 2 ? 4 : Math.ceil(capacity / GRID_COLUMNS);
    nr = Math.min(nr, rows - 1);
  }
  return cellAt(nc, nr, capacity) ?? cell;
}

export function sameCell(a: CellId | null, b: CellId | null): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  return a.kind === 'EQUIPMENT'
    ? a.slot === (b as typeof a).slot
    : a.index === (b as typeof a).index;
}

export function cellKey(cell: CellId): string {
  if (cell.kind === 'EQUIPMENT') return `eq-${cell.slot}`;
  return cell.kind === 'STASH' ? `st-${cell.index}` : `inv-${cell.index}`;
}

/** Player-facing text for a refused intent (`INTENT_RESULT.reason`). */
export const REFUSAL_TEXT: Readonly<Record<string, string>> = {
  INVENTORY_FULL: 'No room in your pack',
  WRONG_SLOT: "That doesn't go there",
  WRONG_USER: "You can't use that",
  NOT_EQUIPPABLE: "That can't be worn",
  NOT_USABLE: "That can't be used",
  NO_EFFECT: 'That would do nothing right now',
  NO_SUCH_ITEM: 'That item is gone',
  SLOT_EMPTY: 'Nothing to take off',
  NOT_IN_GAME: 'Not in the game',
  STASH_FULL: 'The stash is full',
  OUT_OF_REACH: 'Too far from the stash',
};

export function refusalText(reason: string | undefined): string {
  return (reason && REFUSAL_TEXT[reason]) ?? 'That didn’t work';
}

/** Documented shortcuts (shown in the screen's footer and in the README). */
export const SHORTCUTS: readonly { keys: string; action: string }[] = [
  { keys: 'I', action: 'Open or close' },
  { keys: 'Arrows', action: 'Move between slots' },
  { keys: 'Enter', action: 'Pick up / put down' },
  { keys: 'E', action: 'Equip or unequip' },
  { keys: 'U', action: 'Use' },
  { keys: 'S', action: 'Split stack' },
  { keys: 'X', action: 'Drop (⇧X drops one)' },
  { keys: 'T', action: 'Store in / take from the stash (⇧T: one)' },
  { keys: 'Shift+F10', action: 'Actions menu' },
  { keys: 'Esc', action: 'Cancel / close' },
];
