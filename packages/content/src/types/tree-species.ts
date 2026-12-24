import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { LocalizableText } from '../schema/primitives';
import { HexColor } from '../schema/appearance';
import { HookTag, Range, Vec3 } from '../schema/scenery';

/**
 * The forest is a mixed North American forest in lush late summer (bible → Zone rings, "Forest
 * composition"): conifers, hardwoods in full leaf and dead snags. In withered rings
 * (`zone.vegetation.vitality`) the same species stand bare.
 */
export const TREE_KINDS = ['CONIFER', 'HARDWOOD', 'SNAG'] as const;
export const TreeKind = z.enum(TREE_KINDS);
export type TreeKind = z.infer<typeof TreeKind>;

/**
 * The silhouette the renderer builds for a species. Conifers: `SPIRE` (narrow, dense: spruce),
 * `TIERED` (whorled tiers: fir-like), `DROOPING` (soft, wide, nodding top: hemlock), `TUFTED`
 * (tall bare trunk with ragged tufts: old pine). Hardwoods: `SPREADING` (broad, low, wide
 * limbs: oak), `VASE` (limbs fanning upwards: maple), `ROUND` (dense rounded crown: beech),
 * `UPRIGHT` (slender, narrow: birch). Snags: `BROKEN` (snapped top, a few stubs).
 */
export const CROWN_FORMS = [
  'SPIRE',
  'TIERED',
  'DROOPING',
  'TUFTED',
  'SPREADING',
  'VASE',
  'ROUND',
  'UPRIGHT',
  'BROKEN',
] as const;
export type CrownForm = (typeof CROWN_FORMS)[number];

const FORMS_BY_KIND: Readonly<Record<TreeKind, readonly CrownForm[]>> = {
  CONIFER: ['SPIRE', 'TIERED', 'DROOPING', 'TUFTED'],
  HARDWOOD: ['SPREADING', 'VASE', 'ROUND', 'UPRIGHT'],
  SNAG: ['BROKEN'],
};

/** Leaf outlines of the hardwoods. `OVATE` is a toothed oval (beech, birch). */
export const LEAF_SHAPES = ['MAPLE', 'OAK', 'OVATE'] as const;
export type LeafShape = (typeof LEAF_SHAPES)[number];

/** A withered hardwood keeps at most this share of twigs with a few dead leaves. */
export const MAX_HARDWOOD_LEAF_RETENTION = 0.35;

/**
 * A place in a tree where a creature can perch or be glimpsed (Needle Crows, the Scare
 * Director). `at` is in the tree's own space as a fraction of its height (x and z sideways,
 * y up from the base), so it scales with the tree. The renderer grows a limb through every
 * perch, so creatures placed there sit on a branch.
 */
export const Perch = z.object({
  at: Vec3,
  /** What may use it, e.g. `crow`, `glimpse`. Empty means anything. */
  tags: z.array(HookTag).default([]),
});
export type Perch = z.infer<typeof Perch>;

type TreeFields = {
  id: string;
  kind: TreeKind;
  crown: { form: CrownForm; base: number; width: number };
  leafRetention: number;
  colors: { foliage?: string | undefined };
  leafShape?: LeafShape | undefined;
  perches: readonly { at: readonly [number, number, number] }[];
};

/** Kinds match their crown forms; living trees have foliage and snags none; perches sit inside the crown. */
function checkSpecies(def: TreeFields): RuleViolation[] {
  const out: RuleViolation[] = [];
  if (!FORMS_BY_KIND[def.kind].includes(def.crown.form)) {
    out.push({
      id: def.id,
      path: ['crown', 'form'],
      message: `A ${def.kind} needs one of ${FORMS_BY_KIND[def.kind].join(', ')}`,
    });
  }
  if (def.kind !== 'SNAG' && !def.colors.foliage) {
    out.push({
      id: def.id,
      path: ['colors', 'foliage'],
      message: 'Late summer: living trees have foliage',
    });
  }
  if ((def.kind === 'HARDWOOD') !== (def.leafShape !== undefined)) {
    out.push({
      id: def.id,
      path: ['leafShape'],
      message: 'Hardwoods, and only hardwoods, have a leaf shape',
    });
  }
  if (def.kind === 'SNAG' && def.colors.foliage) {
    out.push({
      id: def.id,
      path: ['colors', 'foliage'],
      message: 'Snags are dead: they have no foliage',
    });
  }
  const maxRetention = def.kind === 'HARDWOOD' ? MAX_HARDWOOD_LEAF_RETENTION : 0;
  if (def.kind !== 'CONIFER' && def.leafRetention > maxRetention) {
    out.push({
      id: def.id,
      path: ['leafRetention'],
      message: `Dead leaves left when withered: at most ${maxRetention} for a ${def.kind}`,
    });
  }
  def.perches.forEach((p, i) => {
    const [x, y, z] = p.at;
    const reach = Math.hypot(x, z);
    if (reach > def.crown.width * 1.25 || y > 1 || y < def.crown.base * 0.6) {
      out.push({
        id: def.id,
        path: ['perches', i, 'at'],
        message: 'Perches must sit inside the crown (reach ≤ 1.25 × width, base·0.6 ≤ y ≤ 1)',
      });
    }
  });
  return out;
}

/**
 * The bible's forest: at least three conifers, three hardwoods and a dead snag, each species
 * consistent with its kind.
 */
export function checkTreeSpecies(defs: readonly TreeFields[]): RuleViolation[] {
  const out = defs.flatMap(checkSpecies);
  const minimum: Record<TreeKind, number> = { CONIFER: 3, HARDWOOD: 3, SNAG: 1 };
  for (const kind of TREE_KINDS) {
    const n = defs.filter((d) => d.kind === kind).length;
    if (n < minimum[kind]) {
      out.push({ message: `The forest needs at least ${minimum[kind]} ${kind} species, has ${n}` });
    }
  }
  return out;
}

/**
 * A tree species. Worldgen scatters species by each zone's mix (`zone.vegetation.trees`) and
 * gives every tree a trunk collider; the sim answers perch queries from `perches`; the client
 * builds the species' silhouette from `crown` and `colors` (placeholder meshes generated in
 * code, until the art issues add models).
 */
const TreeSpeciesType = defineContentType(
  'tree-species',
  z.object({
    name: LocalizableText,
    kind: TreeKind,
    /** Height of a full-grown tree. Each tree picks one in this range. */
    height: Range,
    /** Trunk radius at the base, for a tree at the middle of `height` (scales with height). */
    trunkRadius: z.number().positive(),
    crown: z.object({
      form: z.enum(CROWN_FORMS),
      /** Where the crown (or the first limbs) starts, as a fraction of height. */
      base: z.number().min(0).max(1),
      /** Crown radius as a fraction of height. */
      width: z.number().positive().max(1),
      /** Main limbs (hardwoods, snags) or branch whorls (conifers). */
      limbs: z.number().int().min(1).max(24),
    }),
    colors: z.object({
      bark: HexColor,
      /** Average colour of the living crown: needles, or a hardwood's summer leaves. */
      foliage: HexColor.optional(),
      /** The dead leaves still clinging to a hardwood. */
      leaves: HexColor.optional(),
    }),
    leafShape: z.enum(LEAF_SHAPES).optional(),
    /** Share of a hardwood's twigs that still hold a few dead leaves when it is withered. */
    leafRetention: z.number().min(0).max(1).default(0),
    /** Weight multiplier near water (streams, bogs); 1 = indifferent, >1 = likes wet ground. */
    wetland: z.number().nonnegative().default(1),
    perches: z.array(Perch).min(1),
  }),
  { check: checkTreeSpecies },
);
export default TreeSpeciesType;
export type TreeSpeciesDef = ContentOf<typeof TreeSpeciesType>;
