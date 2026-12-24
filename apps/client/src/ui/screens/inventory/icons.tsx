import type { ItemDef } from '@fch/content';
import type { PlayerEquipmentSlot } from '@fch/protocol';
import { itemIconStyle } from '../../../items/icons/atlas';

/*
 * Line icons: vector, so they stay crisp at any pixel ratio (visual quality bar). Every icon is
 * stroked the same way (1.5 units on a 24×24 grid, round caps and joins), so items and slots
 * share one line weight.
 *
 * Items show a rendered 3D icon (#194, ADR 0047): their content `asset` names a model, and the
 * build-time atlas holds its studio render. The line icon in the item's own content definition
 * (`icon.paths`) is the fallback for an item the atlas lacks. This file never chooses an item's
 * icon by id or category. The glyphs here are for the UI itself: empty equipment slots and the
 * HUD's pack button.
 */

export type IconName =
  'head' | 'body' | 'hands' | 'feet' | 'trinket' | 'mainHand' | 'offHand' | 'pack';

const PATHS: Readonly<Record<IconName, readonly string[]>> = {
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

/** Draws stroked paths on the shared 24×24 icon grid. */
function LineIcon({
  paths,
  size,
  className,
}: {
  paths: readonly string[];
  size: number;
  className?: string | undefined;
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
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/** A UI glyph (empty slots, the pack button). */
export function Icon({
  name,
  size = 24,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return <LineIcon paths={PATHS[name]} size={size} className={className} />;
}

/**
 * An item's own icon: its rendered model from the atlas, else the line icon in its content
 * definition. An id that content does not know (a stale save, a newer server) shows the pack
 * glyph rather than nothing.
 */
export function ItemIcon({
  def,
  size = 24,
  className,
  fluid = false,
}: {
  def: ItemDef | undefined;
  size?: number;
  className?: string;
  /** A rendered icon takes its width from `className` (sized to its cell), not from `size`. */
  fluid?: boolean;
}) {
  const rendered = def ? itemIconStyle(def.asset) : null;
  if (rendered) {
    return (
      <span
        className={className}
        data-icon="rendered"
        aria-hidden="true"
        style={{
          ...rendered,
          display: 'block',
          flex: 'none',
          width: fluid ? undefined : size,
          aspectRatio: '1',
          backgroundRepeat: 'no-repeat',
        }}
      />
    );
  }
  return <LineIcon paths={def?.icon.paths ?? PATHS.pack} size={size} className={className} />;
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
