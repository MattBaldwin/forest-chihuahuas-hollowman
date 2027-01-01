import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { HexColor } from '../schema/appearance';
import { LocalizableText } from '../schema/primitives';
import { ref } from '../schema/refs';
import { Range } from '../schema/scenery';
import { ToolKind } from './item';

/**
 * The shape the renderer builds for a node: `WOOD_PILE` (fallen branches and split deadfall),
 * `LOG` (a fallen hardwood trunk to chop), `STONE_PILE` (a scatter of loose stones), `FIBER_PATCH`
 * (a clump of dry reeds and milkweed), `SCRAP_HEAP` (rusted junk), `BONE_PILE` (bones in the
 * leaves). Extend by appending values.
 */
export const RESOURCE_NODE_FORMS = [
  'WOOD_PILE',
  'LOG',
  'STONE_PILE',
  'FIBER_PATCH',
  'SCRAP_HEAP',
  'BONE_PILE',
] as const;
export type ResourceNodeForm = (typeof RESOURCE_NODE_FORMS)[number];

/** Whole numbers `[min, max]`, min ≤ max. */
const CountRange = z
  .tuple([z.number().int().nonnegative(), z.number().int().nonnegative()])
  .refine(([min, max]) => min <= max, 'Range must be [min, max] with min ≤ max');

/** One line of a node's yield table, rolled on every successful gather. */
export const ResourceYield = z.object({
  item: ref('item'),
  /** Units per gather in ring 1, before the node's `richness`. */
  count: CountRange,
  /** Chance this line pays out at all, per gather. */
  chance: z.number().min(0).max(1).default(1),
  /** The line only pays out in this ring or further out (rarer finds deeper in). */
  minRing: z.number().int().min(1).default(1),
});
export type ResourceYield = z.infer<typeof ResourceYield>;

/** A tool that helps with, or is needed for, gathering a node (held in the main hand). */
export const ResourceTool = z.object({
  kind: ToolKind,
  /** Without it the node cannot be gathered at all. */
  required: z.boolean().default(false),
  /** Gather time is divided by this while the tool is held. */
  speed: z.number().min(1).default(1),
});
export type ResourceTool = z.infer<typeof ResourceTool>;

type NodeRuleFields = { id: string; yields: readonly { count: readonly [number, number] }[] };

/** Every node must be able to pay out something. */
export function checkResourceNodes(defs: readonly NodeRuleFields[]): RuleViolation[] {
  return defs.flatMap((def) =>
    def.yields.some((y) => y.count[1] > 0)
      ? []
      : [{ id: def.id, path: ['yields'], message: 'At least one yield must give more than 0' }],
  );
}

/**
 * Something in the forest players gather resources from (#34): deadfall, loose stones, reeds,
 * junk. Worldgen scatters nodes per zone by `zones` and records each one's ring; the sim gathers
 * them through the generic interaction channel and grows them back after `respawn`. Further out,
 * the same node yields more (`richness`) and rarer lines open up (`minRing`).
 */
const ResourceNodeType = defineContentType(
  'resource-node',
  z.object({
    name: LocalizableText,
    /** The verb on the prompt ("Gather", "Chop", "Search"). */
    verb: LocalizableText.default('Gather'),
    form: z.enum(RESOURCE_NODE_FORMS),
    /** Footprint (largest extent) of one node. Each node picks one in this range. */
    size: Range,
    color: HexColor,
    /** A second colour mixed in (bark vs. split wood, rust vs. paint). */
    colorAlt: HexColor.optional(),
    /** A detail colour: moss on wood, lichen on stone, old paint on scrap, antler on bone. */
    colorAccent: HexColor.optional(),
    /**
     * What it is to walk into and over (#483), as shares of `size`: a `MOUND` is rounded on every
     * side, a `LOG` lies along its length. Leave it out for what feet pass through or press flat.
     */
    body: z
      .object({
        shape: z.enum(['MOUND', 'LOG']),
        length: z.number().positive().max(1),
        width: z.number().positive().max(1),
        height: z.number().positive().max(0.5),
      })
      .optional(),
    /** Seconds of channelling per gather, before any tool's speed. */
    gatherSeconds: z.number().positive().max(30),
    /** Gathers before the node is spent. */
    uses: z.number().int().min(1).max(20),
    yields: z.array(ResourceYield).min(1),
    /** Extra yield per ring beyond the first: ring r gives `count × (1 + richness × (r − 1))`. */
    richness: z.number().min(0).max(2).default(0.25),
    tool: ResourceTool.optional(),
    /** Seconds after it is spent until it grows back; omit and it never does. */
    respawn: z.object({ seconds: z.number().positive() }).optional(),
    /**
     * Where it grows: nodes of this kind per hectare (100 m × 100 m) in each zone. Zones not
     * listed get none.
     */
    zones: z.array(z.object({ zone: ref('zone'), weight: z.number().nonnegative() })).min(1),
  }),
  { check: checkResourceNodes },
);
export default ResourceNodeType;
export type ResourceNodeDef = ContentOf<typeof ResourceNodeType>;
