/*
 * The game's own glyphs (#336): one carved style for every touch button and top-row button, from
 * this one file. Woodcut or carved camp-sign marks: heavy filled shapes, no thin strokes, edges
 * cut in slightly uneven facets, and one or two knife cuts inside, always on the side the light
 * comes from (the upper left). Things rather than figures: a boot, a club, a shield, a hand.
 *
 * Every glyph is one path on a 24-unit grid, filled with `currentColor` (non-zero rule). Shapes
 * are wound one way and the knife cuts the other, so a cut is a hole without a mask or an id.
 * The facets come from a fixed hash, never a random number: the same glyph every time.
 */

type Pt = readonly [number, number];
type Poly = readonly Pt[];

export type CarvedName =
  | 'attack'
  | 'interact'
  | 'jump'
  | 'dodge'
  | 'block'
  | 'crouch'
  | 'flashlight'
  | 'gather'
  | 'search'
  | 'pickUp'
  | 'chat'
  | 'map'
  | 'pack';

interface Carving {
  /** The solid shapes. */
  readonly body: readonly Poly[];
  /** Knife cuts and holes, inside a single shape each. */
  readonly cuts: readonly Poly[];
}

// ---------- shape helpers (all on the 24-unit grid) ----------

const P = (...n: number[]): Poly => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i]!, n[i + 1]!]);
  return out;
};

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Points along an ellipse, angles in degrees (0 is +x, 90 is down), both ends included. */
function ell(cx: number, cy: number, rx: number, ry: number, a0 = 0, a1 = 360, steps = 16): Pt[] {
  const out: Pt[] = [];
  const full = Math.abs(a1 - a0) >= 360;
  const n = full ? steps : steps + 1;
  for (let i = 0; i < n; i++) {
    const a = rad(a0 + ((a1 - a0) * i) / steps);
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return out;
}

/** A band round a line, `w0` wide at its start and `w1` at its end (a twig, a handle). */
function taper(line: readonly Pt[], w0: number, w1: number): Poly {
  const lengths = [0];
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!;
    const [bx, by] = line[i]!;
    lengths.push(lengths[i - 1]! + Math.hypot(bx - ax, by - ay));
  }
  const total = lengths[lengths.length - 1]!;
  const left: Pt[] = [];
  const right: Pt[] = [];
  line.forEach(([x, y], i) => {
    const [px, py] = line[Math.max(0, i - 1)]!;
    const [nx, ny] = line[Math.min(line.length - 1, i + 1)]!;
    const dx = nx - px;
    const dy = ny - py;
    const d = Math.hypot(dx, dy) || 1;
    const w = (w0 + ((w1 - w0) * lengths[i]!) / total) / 2;
    left.push([x - (dy / d) * w, y + (dx / d) * w]);
    right.push([x + (dy / d) * w, y - (dx / d) * w]);
  });
  return [...left, ...right.reverse()];
}

/** A pointed sliver from one point to another, `w` wide in the middle (a knife cut, a leaf). */
function slit(x1: number, y1: number, x2: number, y2: number, w: number): Poly {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  const at = (t: number, s: number): Pt => [x1 + dx * t + nx * s, y1 + dy * t + ny * s];
  const h = w / 2;
  return [
    [x1, y1],
    at(0.25, h * 0.75),
    at(0.5, h),
    at(0.75, h * 0.75),
    [x2, y2],
    at(0.75, -h * 0.75),
    at(0.5, -h),
    at(0.25, -h * 0.75),
  ];
}

interface Placement {
  s?: number;
  sx?: number;
  sy?: number;
  r?: number;
  cx?: number;
  cy?: number;
  tx?: number;
  ty?: number;
}

/** Scale, rotate (degrees) about a centre, then move. */
function xf(poly: Poly, o: Placement = {}): Poly {
  const { s = 1, r = 0, cx = 12, cy = 12, tx = 0, ty = 0 } = o;
  const sx = o.sx ?? s;
  const sy = o.sy ?? s;
  const c = Math.cos(rad(r));
  const n = Math.sin(rad(r));
  return poly.map(([x, y]) => {
    const ax = (x - cx) * sx;
    const ay = (y - cy) * sy;
    return [cx + ax * c - ay * n + tx, cy + ax * n + ay * c + ty] as Pt;
  });
}

const xfAll = (polys: readonly Poly[], o: Placement) => polys.map((p) => xf(p, o));

// ---------- the parts more than one glyph shares ----------

/** A work boot, side on, toe to the right: about 14.4 by 12.6, its corner at the origin. */
const BOOT: Poly = [
  [0.9, 0.9],
  [4.2, 0.2],
  [7.4, 0.4],
  [7.6, 1.8],
  [7.9, 5.4],
  [9.8, 6.6],
  [11.8, 7.3],
  ...ell(12, 10.1, 2.4, 2.6, -70, 90, 5),
  [7.4, 12.7],
  [6.6, 11.8],
  [5.2, 11.8],
  [4.6, 12.7],
  [0.6, 12.7],
  [0.4, 9.2],
  [1.1, 5.2],
];
/** The boot's cuts: the instep's lit edge, a lace, and the welt over the sole. */
const BOOT_CUTS = [
  slit(8.4, 7.4, 12.2, 8.6, 0.9),
  slit(1.6, 10.2, 13.4, 10.6, 0.8),
  slit(2, 2.2, 6.4, 1.9, 0.7),
];

/** A hand, fingers up: palm, four fingers and the thumb out to the left. */
function hand(): Poly[] {
  // A finger from its knuckle, leaning `lean` degrees out (the hand spread open).
  const finger = (x: number, top: number, w: number, lean: number): Poly =>
    xf([[x - w / 2, 13], ...ell(x, top + w / 2, w / 2, w / 2, 180, 360, 6), [x + w / 2, 13]], {
      r: lean,
      cx: x,
      cy: 13,
    });
  // prettier-ignore
  return [
    P(6.8, 11.4, 17.4, 11.4, 17.8, 15.6, 16.6, 19.4, 13.4, 21.8, 9.4, 21.8, 7, 19.6, 6.2, 15.6),
    finger(8.2, 5.6, 2.4, -16),
    finger(11, 3.2, 2.4, -5),
    finger(13.8, 3.8, 2.4, 6),
    finger(16.4, 6.6, 2.2, 18),
    taper([[7.6, 17.6], [4.4, 14.6], [1.6, 12.2]], 3.2, 2.5),
  ];
}

// ---------- the glyphs ----------

function build(): Record<CarvedName, Carving> {
  // Jump: a boot leaving the ground, toe up, clear of a hewn slab.
  const jumpOpts = { r: -22, s: 0.92, cx: 7.2, cy: 6.4, tx: 12.8 - 7.2, ty: 6.6 - 6.4 };
  const jump: Carving = {
    body: [xf(BOOT, jumpOpts), P(1.6, 19.8, 12, 19.4, 22.4, 20, 22.2, 22.8, 12, 22.4, 1.8, 22.8)],
    cuts: [...xfAll(BOOT_CUTS, jumpOpts), slit(3.6, 20.9, 9.6, 20.6, 0.7)],
  };

  // Crouch: a hooded figure down on one knee, hunched low under a bough: plainly a person
  // getting low, drawn from the same parts as Dodge's.
  // prettier-ignore
  const crouch: Carving = {
    body: [
      taper([[1.4, 7.4], [5.6, 4.4], [12, 3.2], [18.4, 4.4], [22.6, 7.4]], 2.2, 1.6),
      slit(5.2, 4.8, 4.4, 8.4, 1.6),
      slit(19, 4.8, 19.8, 8.4, 1.6),
      // Hooded head, the hood's peak behind it.
      ell(14, 11.2, 2.7, 2.6, 0, 360, 10),
      P(11.2, 10.6, 10.2, 13.2, 12.6, 12.6),
      // Hunched back, the knee up in front, the other knee down, a hand reaching forward.
      taper([[12.8, 13.4], [10.2, 15.8], [8.8, 18.4]], 4.4, 3.8),
      taper([[9.6, 18.4], [14.4, 17.4], [15.6, 22.4]], 2.8, 2.3),
      taper([[8.6, 18.8], [7.4, 22], [3.6, 22.4]], 2.8, 2.1),
      taper([[12.4, 14.6], [16.2, 16], [18.6, 19.6]], 2, 1.6),
    ],
    cuts: [
      // The dark of the hood's opening, and the lit edge of the back.
      slit(15.2, 10, 15.6, 12.8, 1.4),
      slit(9.4, 16.4, 11.6, 14, 0.8),
      slit(6.4, 6.0, 11, 4.0, 0.6),
    ],
  };

  const streak = (y: number, x0: number, x1: number, w: number) =>
    taper(
      [
        [x0, y + 0.6],
        [(x0 + x1) / 2, y + 0.1],
        [x1, y],
      ],
      0.3,
      w,
    );
  // Dodge: a figure leaning hard to one side, legs wide, a swept trail behind it.
  // prettier-ignore
  const dodge: Carving = {
    body: [
      ell(16.4, 5.2, 2.5, 2.5, 0, 360, 10),
      taper([[15.2, 8.4], [13.4, 11.4], [11.6, 14.2]], 4.6, 3.6),
      taper([[14.6, 9.4], [18, 11.2], [20.6, 10.2]], 2, 1.5),
      taper([[12.2, 13.8], [15.8, 17.4], [18, 21.8]], 2.6, 2.1),
      taper([[11, 14.4], [7.8, 18.2], [4.8, 19.8]], 2.6, 2.1),
      streak(5.2, 2.6, 11.2, 2.1),
      streak(9.4, 0.8, 9.4, 2.3),
      streak(13.4, 2.2, 7.4, 1.9),
    ],
    cuts: [slit(14.4, 9.4, 12.6, 12.6, 0.8), slit(15.2, 3.8, 17.2, 3.6, 0.6)],
  };

  // Light: a long flashlight with a wide head, a clear gap, then one solid beam.
  const lightOpts = { r: -24, s: 0.82, tx: -0.8, ty: 2.4 };
  // prettier-ignore
  const flashlight: Carving = {
    body: xfAll(
      [
        [...ell(2, 12, 1.4, 1.8, 90, 270, 4), [9.6, 10.2], [9.6, 13.8]],
        P(9.4, 10.2, 11.6, 8.6, 11.6, 15.4, 9.4, 13.8),
        P(11.4, 7.4, 13.4, 7.4, 13.4, 16.6, 11.4, 16.6),
        // The beam, a clear gap from the glass.
        P(15, 9.6, 25.2, 5.6, 25.2, 18.4, 15, 14.4),
      ],
      lightOpts,
    ),
    cuts: xfAll(
      [slit(2.6, 11, 8.8, 11, 0.8), slit(9.8, 10.6, 11.2, 9.6, 0.5), slit(16.6, 10.8, 23.8, 8.2, 0.7)],
      lightOpts,
    ),
  };

  // Gather: a hand closed round a twig in leaf.
  const gather: Carving = {
    body: [
      taper(
        [
          [8.4, 22.8],
          [11.4, 14],
          [14.4, 7.4],
          [16.6, 1.4],
        ],
        2.8,
        1.4,
      ),
      slit(14.4, 7.8, 21.8, 4.4, 3.8),
      slit(13.8, 9.4, 7.4, 6.4, 3.4),
      P(
        5.6,
        14.6,
        8.2,
        13.2,
        12,
        13,
        14.6,
        13.8,
        15.2,
        15.8,
        14.8,
        17.8,
        15.2,
        19.6,
        14,
        21.6,
        10.2,
        22.4,
        6.8,
        21.6,
        5.2,
        19.4,
      ),
      taper(
        [
          [6, 15.4],
          [8.8, 13],
          [13, 13.4],
        ],
        2.8,
        2.2,
      ),
    ],
    cuts: [
      slit(10.8, 16.2, 14.2, 16.4, 0.8),
      slit(10.8, 18.6, 14.2, 18.8, 0.8),
      slit(15.8, 7, 20.2, 5, 0.8),
      slit(12.4, 8.8, 9, 7.2, 0.7),
    ],
  };

  // Use: an open hand, reaching.
  const interact: Carving = {
    body: xfAll(hand(), { r: 24, tx: 1.8, ty: 0.4 }),
    cuts: xfAll([slit(9, 15.4, 15, 14.4, 0.9)], { r: 24, tx: 1.8, ty: 0.4 }),
  };

  // Pick up: a cupped hand, side on, closing over a pouch tied at the neck.
  // prettier-ignore
  const pickUp: Carving = {
    body: [
      // The back of the hand from the wrist, curling down into the fingers.
      taper([[22.6, 4], [18, 4.4], [13, 5.4], [9.2, 7.4], [6.8, 10.2], [6.2, 13.6]], 5.2, 2.6),
      // The thumb, under the palm.
      taper([[16.6, 5.6], [16.8, 8.6], [15.4, 11.6]], 2.8, 2),
      // The pouch, its neck and the tie's two ends.
      ell(11.2, 18.8, 5.8, 4, 0, 360, 14),
      P(9.8, 14.2, 12.6, 14.2, 13.2, 15.8, 9.2, 15.8),
      slit(11.2, 14.4, 8.4, 12.4, 1.8),
      slit(11.2, 14.4, 14, 12.4, 1.8),
    ],
    cuts: [
      // The knuckles: where the fingers part as they curl.
      slit(7.6, 7.2, 9.8, 9.2, 0.7),
      slit(5.4, 10.6, 7.8, 11.4, 0.7),
      // The lit edge of the hand, the tie, and the pouch.
      slit(12.4, 4.9, 18, 3.6, 0.8),
      slit(9.8, 15, 12.6, 15, 0.6),
      slit(6.8, 18.4, 9.4, 16.2, 0.9),
    ],
  };

  // Attack: a club studded with nails.
  const attackOpts = { r: -45, s: 0.94, ty: -1.6 };
  const nail = (bx: number, by: number, tx: number, ty: number): Poly => [
    [bx - 0.8, by],
    [tx, ty],
    [bx + 0.8, by],
  ];
  const attack: Carving = {
    body: xfAll(
      [
        taper(
          [
            [1.6, 12],
            [11, 12],
          ],
          2.8,
          3.4,
        ),
        ell(1.8, 12, 1.5, 2.2, 0, 360, 10),
        P(10, 10.1, 16, 8.4, 21.4, 7.6, 23.6, 9.4, 23.6, 14.6, 21.4, 16.4, 16, 15.6, 10, 13.9),
        nail(14.6, 8.9, 14.3, 6),
        nail(19.4, 8.1, 19.3, 5.2),
        nail(16.8, 15.6, 16.6, 18.4),
        nail(21.4, 16.3, 21.6, 19),
      ],
      attackOpts,
    ),
    cuts: xfAll([slit(11.6, 11, 21.8, 9.6, 0.9), slit(3.6, 12, 8, 12, 0.7)], attackOpts),
  };

  const BLOCK_AT = { r: -7, s: 0.96, tx: 0.8, ty: 0.2 };
  // Block: a shield hewn from planks, raised a little, an iron boss in its middle.
  // prettier-ignore
  const block: Carving = {
    body: [
      xf(P(4.4, 2.6, 8.4, 1.6, 12, 1.2, 15.6, 1.6, 19.6, 2.6, 19.4, 8.6, 18.2, 13.4, 15.6, 17.8, 12, 23.2, 8.4, 17.8, 5.8, 13.4, 4.6, 8.6), BLOCK_AT),
      xf(ell(12, 9.6, 1.6, 1.6, 0, 360, 8), BLOCK_AT),
    ],
    cuts: xfAll(
      [
        ell(12, 9.6, 2.9, 2.9, 0, 360, 12),
        slit(8.2, 3.2, 8.3, 15.4, 0.8),
        slit(15.8, 3.2, 15.7, 15.4, 0.8),
        slit(6.2, 4.4, 6.5, 10.6, 0.9),
      ],
      BLOCK_AT,
    ),
  };

  // Search: a heavy lens with a glint.
  const search: Carving = {
    body: [
      ell(10, 10, 7.6, 7.6, 0, 360, 18),
      taper(
        [
          [14.6, 14.6],
          [21.8, 21.8],
        ],
        3.8,
        4,
      ),
      slit(6.2, 9.8, 8.6, 6.4, 1.6),
    ],
    cuts: [ell(10, 10, 4.6, 4.6, 0, 360, 14), slit(16.6, 17.4, 20.6, 21.4, 0.8)],
  };

  // Chat: a speech bubble with three cut dots.
  const chat: Carving = {
    body: [ell(12, 10.2, 10.6, 6.8, 0, 360, 20), P(4.8, 14.6, 9.6, 16.4, 3, 22.2)],
    cuts: [
      ell(7.3, 10.2, 1.6, 1.6, 0, 360, 8),
      ell(12, 10.2, 1.6, 1.6, 0, 360, 8),
      ell(16.7, 10.2, 1.6, 1.6, 0, 360, 8),
      slit(5.4, 6.6, 8.8, 4.4, 0.8),
    ],
  };

  // Map (the Ping button): a folded map with a pin cut through it.
  const map: Carving = {
    body: [
      P(1.2, 6.6, 7.4, 4.1, 7.4, 19.6, 1.2, 22.1),
      P(9.2, 4.1, 14.8, 6.6, 14.8, 22.1, 9.2, 19.6),
      P(16.6, 6.6, 22.8, 4.1, 22.8, 19.6, 16.6, 22.1),
    ],
    cuts: [[...ell(12, 11.6, 1.9, 1.9, 150, 390, 8), [12, 16]], slit(2.8, 8.4, 2.9, 19.6, 0.8)],
  };

  // Pack: a backpack, two straps, one flap with a buckle, a small carry loop.
  // prettier-ignore
  const pack: Carving = {
    body: [
      P(6.6, 8.4, 7.8, 5.6, 9.8, 4.4, 14.2, 4.4, 16.2, 5.6, 17.4, 8.4, 17.8, 20.6, 16.6, 22.4, 7.4, 22.4, 6.2, 20.6),
      taper(ell(12, 4.6, 2, 2.2, 200, 340, 5), 1.6, 1.6),
      // The buckle's tongue, inside its cut frame.
      P(11.3, 13.4, 12.7, 13.4, 12.7, 14.8, 11.3, 14.8),
    ],
    cuts: [
      // The flap's edge.
      P(7.4, 10.2, 12, 11.6, 16.6, 10.2, 16.4, 11.8, 12, 13.2, 7.6, 11.8),
      // The buckle's frame.
      P(10.6, 12.8, 13.4, 12.8, 13.4, 15.4, 10.6, 15.4),
      // The two straps.
      slit(9, 13.6, 9.1, 21.4, 1.4),
      slit(15, 13.6, 14.9, 21.4, 1.4),
      // The lit edge.
      slit(7.4, 7.6, 9.4, 5.9, 0.7),
    ],
  };

  return {
    attack,
    interact,
    jump,
    dodge,
    block,
    crouch,
    flashlight,
    gather,
    search,
    pickUp,
    chat,
    map,
    pack,
  };
}

// ---------- carving: uneven cut edges, one winding for shapes and the other for cuts ----------

/** A fixed hash in [-1, 1]: the same facets every time. */
function hash(a: number, b: number, c: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

const area = (p: Poly) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i]!;
    const [x2, y2] = p[(i + 1) % p.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
};

/** How far a cut edge wanders from the drawn line, in grid units. */
const CHISEL = 0.3;

/** Breaks each long edge into facets that wander a little off the line, as a knife leaves it. */
function carve(poly: Poly, seed: number): Pt[] {
  const out: Pt[] = [];
  poly.forEach(([x1, y1], i) => {
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    const len = Math.hypot(x2 - x1, y2 - y1);
    out.push([x1, y1]);
    const n = Math.floor(len / 1.7);
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      const off = hash(seed, i, k) * CHISEL;
      out.push([
        x1 + (x2 - x1) * t - ((y2 - y1) / len) * off,
        y1 + (y2 - y1) * t + ((x2 - x1) / len) * off,
      ]);
    }
  });
  return out;
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);

function toPath(poly: readonly Pt[], positive: boolean): string {
  const pts = area(poly) > 0 === positive ? poly : [...poly].reverse();
  return `M${pts.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join('L')}Z`;
}

const NAMES: readonly CarvedName[] = [
  'attack',
  'interact',
  'jump',
  'dodge',
  'block',
  'crouch',
  'flashlight',
  'gather',
  'search',
  'pickUp',
  'chat',
  'map',
  'pack',
];

function compile(): Record<CarvedName, string> {
  const defs = build();
  const out = {} as Record<CarvedName, string>;
  NAMES.forEach((name, g) => {
    const { body, cuts } = defs[name];
    out[name] =
      body.map((p, i) => toPath(carve(p, g * 31 + i), true)).join('') +
      cuts.map((p) => toPath(p, false)).join('');
  });
  return out;
}

/** Every carved glyph as one SVG path on the 24-unit grid (fill `currentColor`, non-zero). */
export const CARVED: Readonly<Record<CarvedName, string>> = compile();

export const CARVED_NAMES = NAMES;
