import type { TouchIcon } from '../../input/touch/touch-layout';

/*
 * Touch button glyphs (#219): line icons on a 24×24 grid, stroked like the inventory icons
 * (1.5 units, round caps and joins), so they stay crisp at any pixel ratio.
 */
const PATHS: Readonly<Partial<Record<TouchIcon, readonly string[]>>> = {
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
  // A round shield.
  block: ['M12 3.5 19 6v5.5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6Z', 'M12 7v10'],
  // Use, on something to search: a lens.
  search: ['M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z', 'M15 15l5 5'],
  // Use, on something to pick up: down into the pack.
  pickUp: ['M12 4v10', 'M8 10l4 4 4-4', 'M5 15v4h14v-4'],
};

/** A heavy glyph (#336): filled shapes and thick strokes, read by silhouette alone. */
export interface HeavyGlyph {
  /** Filled shapes (even-odd, so a shape can cut a hole in another). */
  readonly fill?: readonly string[];
  /** Thick strokes, round caps and joins. */
  readonly stroke?: readonly string[];
  /** Stroke width on the 24-unit grid. */
  readonly weight?: number;
  /** An SVG transform for the whole glyph. */
  readonly transform?: string;
}

/** A filled dot, as a path (a head, a hole). */
const dot = (cx: number, cy: number, r: number) =>
  `M${cx + r} ${cy}a${r} ${r} 0 1 1-${2 * r} 0 ${r} ${r} 0 0 1 ${2 * r} 0Z`;

/*
 * #336: hand-drawn heavy glyphs, one idea each, told apart by silhouette alone (checked at 20 pt,
 * blurred and in grey): a figure in the air, a figure low under a bar, a figure lunging aside, a
 * torch with its beam, a sprig. Drawn about 22 of the 24 units, so ~18 pt in a 20 pt box.
 */
export const HEAVY: Readonly<Partial<Record<TouchIcon, HeavyGlyph>>> = {
  // A figure in the air, knees tucked, over the ground.
  jump: {
    fill: [dot(12, 3.9, 2.6)],
    stroke: [
      'M6 7l6 3.5 6-3.5',
      'M12 10v4',
      'M12 14l-4 1.8 1.6 3',
      'M12 14l4 1.8-1.6 3',
      'M4 22h16',
    ],
  },
  // A figure low, under a bar.
  crouch: {
    fill: [dot(16, 8.6, 2.6)],
    stroke: [
      'M3 3h18',
      'M14 12 8.5 15',
      'M8.5 15l6 1.2-1 4.3',
      'M8.5 15 6.5 20.5',
      'M14 12l3.5 2.5',
      'M3 22.2h18',
    ],
  },
  // A figure lunging aside, with speed lines.
  dodge: {
    fill: [dot(17.5, 4.8, 2.6)],
    stroke: [
      'M16 8.5 11 14',
      'M16 8.5l4 3',
      'M14.5 10.2 10 9',
      'M11 14l4.5 3-.8 4.5',
      'M11 14l-5 3.5',
      'M2 11h4.5',
      'M2 16h2.5',
    ],
  },
  // A torch and the wedge of its beam.
  flashlight: {
    transform: 'rotate(-45 12 12) translate(12 12) scale(0.95) translate(-11.8 -12)',
    fill: [
      'M3 9.6h7.8v4.8H3a1.4 1.4 0 0 1-1.4-1.4v-2a1.4 1.4 0 0 1 1.4-1.4Z',
      'M11.8 9.6 15 7.2h1v9.6h-1l-3.2-2.4Z',
      'M17.6 8.4 23.5 5v14l-5.9-3.4Z',
    ],
  },
  // Use, on something to gather: a sprig.
  gather: {
    fill: [
      'M10.6 14C6.4 14.8 3.2 12.6 2.5 8.2c4.2-.5 7.4 1.6 8.1 5.8Z',
      'M13 10c.1-4.3 2.8-7.2 7.2-8-.1 4.3-2.8 7.2-7.2 8Z',
      'M12.4 12.6c3.7-2.2 7.6-1.6 10.1 2-3.7 2.1-7.6 1.5-10.1-2Z',
    ],
    stroke: ['M7 21.5c1.5-6 4.5-11 10-16'],
  },
};

/** Draws a heavy glyph's shapes (#336); shared with the comms buttons. */
export function HeavyShapes({ glyph }: { glyph: HeavyGlyph }) {
  return (
    <g transform={glyph.transform}>
      {glyph.fill?.map((d) => (
        <path key={d} d={d} fill="currentColor" fillRule="evenodd" stroke="none" />
      ))}
      {glyph.stroke?.map((d) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={glyph.weight ?? 2.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}

/** The least box a touch glyph is drawn in (#336): 20 pt, the drawing ~18 pt inside it. */
export const GLYPH_MIN = 20;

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
      {HEAVY[name] ? (
        <HeavyShapes glyph={HEAVY[name]} />
      ) : (
        PATHS[name]?.map((d) => <path key={d} d={d} />)
      )}
    </svg>
  );
}
