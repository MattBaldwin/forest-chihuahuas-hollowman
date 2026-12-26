import { CARVED, CARVED_INK, type CarvedName } from './carved-icons';

/** The carved glyphs reach from 0.5 to 23.5 on their grid: the box is the ink, no more. */
const VIEW = '0.5 0.5 23 23';

/**
 * One of the game's carved glyphs (#336), in `currentColor`. `fitInk` (#296 round 8): the box is
 * cut to the ink's height, at the same scale, so whatever sits under it is spaced from the ink.
 */
export function CarvedIcon({
  name,
  size,
  fitInk = false,
}: {
  name: CarvedName;
  size: number;
  fitInk?: boolean;
}) {
  const ink = CARVED_INK[name];
  const top = fitInk ? ink.top : 0.5;
  const tall = fitInk ? ink.bottom - ink.top : 23;
  return (
    <svg
      width={size}
      height={Math.round(((size * tall) / 23) * 100) / 100}
      viewBox={fitInk ? `0.5 ${top} 23 ${tall}` : VIEW}
      aria-hidden="true"
      data-glyph-name={name}
    >
      <path d={CARVED[name]} fill="currentColor" />
    </svg>
  );
}
