import { CARVED, type CarvedName } from './carved-icons';

/** The carved glyphs reach from 0.5 to 23.5 on their grid: the box is the ink, no more. */
const VIEW = '0.5 0.5 23 23';

/** One of the game's carved glyphs (#336), in `currentColor`. */
export function CarvedIcon({ name, size }: { name: CarvedName; size: number }) {
  return (
    <svg width={size} height={size} viewBox={VIEW} aria-hidden="true" data-glyph-name={name}>
      <path d={CARVED[name]} fill="currentColor" />
    </svg>
  );
}
