import { z } from 'zod';
import { HexColor } from './appearance';

/**
 * Schema pieces shared by the scenery content types (trees, ground cover, points of interest,
 * their parts and landmarks). All distances are metres.
 */

/** `[min, max]`, min ≤ max. */
export const Range = z
  .tuple([z.number().nonnegative(), z.number().nonnegative()])
  .refine(([min, max]) => min <= max, 'Range must be [min, max] with min ≤ max');
export type Range = z.infer<typeof Range>;

/** `[x, y, z]`. */
export const Vec3 = z.tuple([z.number(), z.number(), z.number()]);
export type Vec3 = z.infer<typeof Vec3>;

/** Primitive shapes a placeholder model is built from. */
export const PLACEHOLDER_SHAPES = [
  'BOX',
  'CYLINDER',
  'CONE',
  'SPHERE',
  'WEDGE',
  'ROCK',
  'MOUND',
  'CRUMPLE',
  'CLOTH',
  'TARP',
  'ARC',
  'STUMP',
  'DRAPE',
  'LOFT',
  'PANEL',
] as const;
export type PlaceholderShapeType = (typeof PLACEHOLDER_SHAPES)[number];

const Fraction = z.number().min(0).max(1);

/** One cross-section of a `LOFT`: its middle, and its radius sideways and from front to back. */
export const LoftRing = z.object({ at: Vec3, r: z.tuple([z.number().min(0), z.number().min(0)]) });
export type LoftRing = z.infer<typeof LoftRing>;

/**
 * One primitive of a placeholder model, in the model's own space (+Y up, +Z forward, origin on
 * the ground). `size` is the bounding box (width, height, depth); `at` is its centre; `rotation`
 * is Euler XYZ in radians. A `WEDGE` is a triangular prism with its ridge along Z (a tent or a
 * roof). `ROCK` is a lumpy stone; `MOUND` a ragged heap (ash, soil); `CRUMPLE` fabric fallen over
 * something; `CLOTH` hangs in folds from its top edge, facing Z; `TARP` lies flat, held at its
 * corners and sagging; `ARC` is a pole bent into an arch across X, `size[2]` thick;
 * `STUMP` is a cut trunk whose roots run out to the box's sides and into the ground at its foot (the
 * trunk itself is 0.4 of the box wide). `DRAPE` is a sheet hung from its `ties`: it sags between them
 * and its folds run out from them, down to a torn hem at the box's bottom. `LOFT` is one skin
 * through `rings`: a tapering trunk, a coat's body, a sleeve, a hood. `PANEL` is a sheet
 * through the points of `net`: a tent's fallen side.
 */
export const PlaceholderShape = z
  .object({
    shape: z.enum(PLACEHOLDER_SHAPES),
    size: Vec3,
    at: Vec3,
    rotation: Vec3.optional(),
    /** Rounds a `BOX`'s edges by this radius, in metres (at most half its smallest side). */
    bevel: z.number().positive().optional(),
    color: HexColor,
    /** Fades to this colour at the shape's own top (its +Y end): a mirror's sky, a stained foot. */
    colorTop: HexColor.optional(),
    /** Where a `DRAPE`'s top edge is held, from one end to the other, in metres from `at`. */
    ties: z.array(Vec3).min(2).optional(),
    /** The cross-sections of a `LOFT`, from one end to the other, in metres from `at`. */
    rings: z.array(LoftRing).min(2).optional(),
    /** How far a `DRAPE` is folded over the line it hangs on and down behind it (m). */
    over: z.number().positive().optional(),
    /** The points a `PANEL` runs through, row by row (as many in each), in metres from `at`. */
    net: z.array(z.array(Vec3).min(2)).min(2).optional(),
    /** Holes torn in a `DRAPE` or `PANEL`: where (0..1 across and down) and how wide (m). */
    holes: z
      .array(z.object({ at: z.tuple([Fraction, Fraction]), r: z.number().positive() }))
      .optional(),
    /** Folds round a `LOFT` made of cloth: how many, and how deep at its end (part of its radius). */
    folds: z
      .object({ count: z.number().int().positive(), depth: z.number().min(0).max(0.5) })
      .optional(),
    /** A `LOFT` whose last ring is open: one looks into it, on a lining that goes dark inside. */
    open: z.object({ lining: HexColor }).optional(),
    /** A band turned up at a `LOFT`'s last ring, this wide (m): a cuff, a hem, the rim of a hood. */
    cuff: z.number().positive().optional(),
    /** A `LOFT` that closes down its front (+Z), one side over the other, with this many buttons. */
    front: z.object({ buttons: z.number().int().min(0) }).optional(),
    /** Pockets sewn on a `LOFT`: how far along it, how far round from the front (rad), how big (m). */
    pockets: z
      .array(
        z.object({
          along: Fraction,
          round: z.number(),
          size: z.tuple([z.number().positive(), z.number().positive()]),
        }),
      )
      .optional(),
    /** A `LOFT` that is a branch: how far it wanders (m), and how many twigs it has. */
    crooked: z.object({ by: z.number().min(0), twigs: z.number().int().min(0) }).optional(),
    /** Another colour from the model's ground up to a ragged edge at this height: soot, damp, burns. */
    stain: z.object({ color: HexColor, height: z.number(), ragged: z.number().min(0) }).optional(),
  })
  .refine(
    (s) => (s.shape === 'DRAPE') === (s.ties !== undefined),
    'A DRAPE, and only that, has ties',
  )
  .refine(
    (s) => (s.shape === 'PANEL') === (s.net !== undefined),
    'A PANEL, and only that, has a net',
  )
  .refine(
    (s) => (s.shape === 'LOFT') === (s.rings !== undefined),
    'A LOFT, and only that, has rings',
  )
  .refine(
    (s) =>
      [...(s.ties ?? []), ...(s.rings ?? []).map((r) => r.at), ...(s.net ?? []).flat()].every((p) =>
        p.every((v, i) => Math.abs(v) <= s.size[i]! / 2 + 0.05),
      ),
    'Ties, rings and net lie inside the box',
  );
export type PlaceholderShape = z.infer<typeof PlaceholderShape>;

/**
 * A model built from primitives until the art issues replace it with a glTF asset. Generated in
 * code, so it costs no download and needs no third-party licence.
 */
export const Placeholder = z.array(PlaceholderShape).min(1);
export type Placeholder = z.infer<typeof Placeholder>;

/** How a posed body rests: slumped sitting on the ground, or on its back. */
export const FIGURE_POSES = ['SITTING', 'LYING'] as const;

/**
 * A person's body in a model, drained and still: the game's own player body, posed once and drawn
 * as part of the model. `at` is where it rests (its lowest point) and `yaw` turns it; at yaw 0 it
 * faces +Z (a lying body's head points to +Z).
 */
export const Figure = z.object({
  pose: z.enum(FIGURE_POSES),
  at: Vec3.default([0, 0, 0]),
  yaw: z.number().default(0),
});
export type Figure = z.infer<typeof Figure>;

/** A static obstacle: an upright cylinder at the thing's position. */
export const Blocker = z.object({ radius: z.number().positive(), height: z.number().positive() });
export type Blocker = z.infer<typeof Blocker>;

/** Hook tags are kebab-case: the Scare Director's scares name the tags they can use. */
export const HookTag = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Hook tags are kebab-case, e.g. "tent-flap-moves"');

/**
 * A place in or on a model where something can happen: a scare (a whisper from the tent, a
 * shape behind the car), a loot spawn, a creature perch. `at` is in the model's space.
 */
export const Hook = z.object({ tag: HookTag, at: Vec3 });
export type Hook = z.infer<typeof Hook>;
