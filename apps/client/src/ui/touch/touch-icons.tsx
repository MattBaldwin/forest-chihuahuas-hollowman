import type { TouchIcon } from '../../input/touch/touch-layout';

/*
 * Touch button glyphs (#219): line icons on a 24×24 grid, stroked like the inventory icons
 * (1.5 units, round caps and joins), so they stay crisp at any pixel ratio.
 */
const PATHS: Readonly<Record<TouchIcon, readonly string[]>> = {
  // A blade, tip up-right, with a cross guard.
  attack: [
    'M19 5 9.5 14.5',
    'M19 5v3.5L11 16.5',
    'M19 5h-3.5L7.5 13',
    'M7 12l5 5',
    'M8.5 15.5 5 19',
  ],
  // A hand reaching: open palm.
  interact: [
    'M8 13V6.5a1.3 1.3 0 0 1 2.6 0V11',
    'M10.6 11V5a1.3 1.3 0 0 1 2.6 0v6',
    'M13.2 11V6a1.3 1.3 0 0 1 2.6 0v6',
    'M15.8 12V9a1.3 1.3 0 0 1 2.6 0v5c0 3.6-2.6 6-6 6-2.4 0-3.8-1-5-2.8L5.2 14c-.7-1 .5-2.3 1.5-1.6L8 13.5',
  ],
  // An arrow up off a line.
  jump: ['M12 16V5', 'M7.5 9.5 12 5l4.5 4.5', 'M5 20h14'],
  // Motion lines and a sidestep arrow.
  dodge: ['M9 12h11', 'M16 8l4 4-4 4', 'M4 8h3', 'M3 12h3', 'M4 16h3'],
  // A round shield.
  block: ['M12 3.5 19 6v5.5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6Z', 'M12 7v10'],
  // A low figure: chevrons down.
  crouch: ['M6 7l6 5 6-5', 'M6 13l6 5 6-5'],
  // Use, on something to gather (#296 round 3): two sticks bound together.
  gather: ['M5 17 15 5', 'M9 19 19 7', 'M9.5 10.5l4 4'],
  // Use, on something to search: a lens.
  search: ['M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z', 'M15 15l5 5'],
  // Use, on something to pick up: down into the pack.
  pickUp: ['M12 4v10', 'M8 10l4 4 4-4', 'M5 15v4h14v-4'],
  // A torch and its beam.
  flashlight: [
    'M4 14.5 9.5 9l5.5 5.5L9.5 20Z',
    'M12.5 12 16 8.5',
    'M15 5.5l1-2',
    'M18.5 9l2-1',
    'M17.5 6.5 19.5 4.5',
  ],
};

export function TouchGlyph({ name, size = 26 }: { name: TouchIcon; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
