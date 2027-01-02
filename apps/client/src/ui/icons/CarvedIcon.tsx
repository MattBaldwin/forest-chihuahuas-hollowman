import { CARVED, CARVED_INK, type CarvedName } from './carved-icons';

/** The carved glyphs reach from 0.5 to 23.5 on their grid: the box is the ink, no more. */
const VIEW = '0.5 0.5 23 23';

/**
 * One of the game's carved glyphs (#336), in `currentColor`. `fitInk` (#296 round 8): the box is
 * cut to the ink's height, at the same scale, so whatever sits under it is spaced from the ink.
 * `fitWidth` (#397 follow-up 5): cut to the ink's width likewise, so a glyph set in a line of
 * words is spaced from its neighbours by its ink.
 */
export function CarvedIcon({
  name,
  size,
  fitInk = false,
  fitWidth = false,
}: {
  name: CarvedName;
  size: number;
  fitInk?: boolean;
  fitWidth?: boolean;
}) {
  const ink = CARVED_INK[name];
  const top = fitInk ? ink.top : 0.5;
  const tall = fitInk ? ink.bottom - ink.top : 23;
  const left = fitWidth ? ink.left : 0.5;
  const wide = fitWidth ? ink.right - ink.left : 23;
  const px = (units: number) => Math.round(((size * units) / 23) * 100) / 100;
  return (
    <svg
      width={px(wide)}
      height={px(tall)}
      viewBox={fitInk || fitWidth ? `${left} ${top} ${wide} ${tall}` : VIEW}
      aria-hidden="true"
      data-glyph-name={name}
    >
      <path d={CARVED[name]} fill="currentColor" />
    </svg>
  );
}
