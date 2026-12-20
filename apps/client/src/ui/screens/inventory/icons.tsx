import type { ItemDef } from '@fch/content';
import type { PlayerEquipmentSlot } from '@fch/protocol';

/*
 * Line icons for items and slots: vector, so they stay crisp at any pixel ratio (visual quality
 * bar). Chosen by category and slot kind, never by item id, so new items get an icon from data.
 * Item models replace these when item art arrives.
 */

export type IconName =
  | 'resource'
  | 'weapon'
  | 'head'
  | 'body'
  | 'hands'
  | 'feet'
  | 'trinket'
  | 'consumable'
  | 'light'
  | 'key'
  | 'collar'
  | 'mainHand'
  | 'offHand'
  | 'pack';

const PATHS: Readonly<Record<IconName, readonly string[]>> = {
  // A bundle of split wood.
  resource: [
    'M4 15.5 13 7l3.5 3.5-9 8.5Z',
    'M8 10.5 17 4l3 3.8-9 6.5',
    'M14.5 16.5H20v3.5h-5.5Z',
    'M5.5 17.5l1.8 1.8',
  ],
  // A hatchet.
  weapon: ['M5 20 15.5 9.5', 'M13 5.5c2.5-1.8 5.6-1.6 7 .5l-5.4 5.4-3.2-3.2Z', 'M4 21l2-2'],
  // A knit cap.
  head: [
    'M5 15c0-4.4 3.1-8 7-8s7 3.6 7 8',
    'M4 15h16v3H4Z',
    'M12 7V5',
    'M12 4.2a1.2 1.2 0 1 0 0 .01',
  ],
  // A jacket.
  body: [
    'M9 4 5 6l-2 7 3 1 1-4v10h10V10l1 4 3-1-2-7-4-2',
    'M9 4c.6 1.4 1.6 2 3 2s2.4-.6 3-2',
    'M12 6v14',
  ],
  // A work glove.
  hands: [
    'M8 20v-4L5.5 12.5c-.8-1.1.6-2.4 1.6-1.5L8 12V5.5a1.2 1.2 0 0 1 2.4 0V10',
    'M10.4 10V4.5a1.2 1.2 0 0 1 2.4 0V10',
    'M12.8 10V5.5a1.2 1.2 0 0 1 2.4 0V10.5',
    'M15.2 10.5V7.5a1.2 1.2 0 0 1 2.4 0V15l-1.6 5Z',
    'M8 20h8',
  ],
  // A hiking boot.
  feet: ['M7 4h5v8l6 2.5c1.3.6 2 1.6 2 2.9V19H5V14l2-1Z', 'M5 17h15', 'M9.5 7H12M9.5 10H12'],
  // An acorn charm.
  trinket: [
    'M6 10.5h12',
    'M6.5 10.5C6.5 7 9 5.5 12 5.5s5.5 1.5 5.5 5',
    'M7.5 10.5c0 5 2.2 8.5 4.5 9.5 2.3-1 4.5-4.5 4.5-9.5',
    'M12 5.5V3.5',
  ],
  // A flask.
  consumable: [
    'M10 3h4',
    'M10.5 3v5L6 17a2.4 2.4 0 0 0 2.2 3.5h7.6A2.4 2.4 0 0 0 18 17l-4.5-9V3',
    'M8 14h8',
  ],
  // A torch with a flame.
  light: [
    'M10.5 11h3l-1 10h-1Z',
    'M12 3c2.2 2.2 3 3.8 3 5.2A3 3 0 0 1 12 11a3 3 0 0 1-3-2.8c0-1.4.8-2.6 1.8-3.4.1 1 .5 1.6 1.2 2C12 5.6 11.8 4.4 12 3Z',
  ],
  // A key.
  key: ['M14.5 9.5a4 4 0 1 0 .01 0', 'M11.5 12.5 4 20', 'M6 18l2 2', 'M8 16l2 2'],
  // A collar with a tag.
  collar: [
    'M4 10c0 2.8 3.6 5 8 5s8-2.2 8-5',
    'M4 8c0 2.8 3.6 5 8 5s8-2.2 8-5',
    'M12 15v1.5',
    'M12 19.5a1.5 1.5 0 1 0 .01 0',
  ],
  // A knife (empty main hand).
  mainHand: ['M5 19 15 9l2.5-4.5L19 6l-4.5 2.5', 'M5 19l-1 1', 'M7.5 14.5l2 2'],
  // A lantern (empty off hand).
  offHand: [
    'M9 6h6',
    'M12 3v3',
    'M8 8h8l-.5 10h-7Z',
    'M7 18h10v2H7Z',
    'M12 11c1 1 1.4 1.8 1.4 2.5a1.4 1.4 0 0 1-2.8 0c0-.7.4-1.5 1.4-2.5Z',
  ],
  // A backpack (the HUD button).
  pack: [
    'M7 9a5 5 0 0 1 10 0v10.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19.5Z',
    'M10 4.5V3.5h4v1',
    'M9.5 13h5v4h-5Z',
    'M7 11H5.5v6.5H7M17 11h1.5v6.5H17',
  ],
};

export function Icon({
  name,
  size = 24,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

const ARMOR_ICON: Readonly<Record<string, IconName>> = {
  HEAD: 'head',
  BODY: 'body',
  HANDS: 'hands',
  FEET: 'feet',
};

/** An item's icon, from its category (and slot kind, for armour). */
export function itemIcon(def: ItemDef | undefined): IconName {
  switch (def?.category) {
    case 'WEAPON':
      return 'weapon';
    case 'ARMOR':
      return ARMOR_ICON[def.equipSlot ?? ''] ?? 'body';
    case 'TRINKET':
      return 'trinket';
    case 'CONSUMABLE':
      return 'consumable';
    case 'LIGHT':
      return 'light';
    case 'KEY':
      return 'key';
    case 'CHIHUAHUA_GEAR':
      return 'collar';
    default:
      return 'resource';
  }
}

/** The faint icon an empty equipment slot shows. */
export const SLOT_ICON: Readonly<Record<PlayerEquipmentSlot, IconName>> = {
  HEAD: 'head',
  BODY: 'body',
  HANDS: 'hands',
  FEET: 'feet',
  MAIN_HAND: 'mainHand',
  OFF_HAND: 'offHand',
  TRINKET_1: 'trinket',
  TRINKET_2: 'trinket',
};
