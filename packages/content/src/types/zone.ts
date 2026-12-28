import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { AssetRef, LocalizableText, RARITIES, Rarity } from '../schema/primitives';
import { ref } from '../schema/refs';

/** Difficulty of a zone ring, easiest first (bible → Zone rings). */
export const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD', 'VERY_HARD', 'EXTREME'] as const;
export const Difficulty = z.enum(DIFFICULTIES);
export type Difficulty = z.infer<typeof Difficulty>;

/**
 * Terrain feature types worldgen places in every ring (bible → Exploration variety).
 * `STREAM` covers streams and rivers; `GULLY` covers gullies and ravines.
 */
export const TERRAIN_FEATURE_TYPES = [
  'STREAM',
  'GULLY',
  'RIDGE',
  'OUTCROP',
  'BOG',
  'DEADFALL',
] as const;
export type TerrainFeatureType = (typeof TERRAIN_FEATURE_TYPES)[number];

const HexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'Colours are "#rrggbb"');

/** `[min, max]` in metres, min ≤ max. */
const Range = z
  .tuple([z.number().nonnegative(), z.number().nonnegative()])
  .refine(([min, max]) => min <= max, 'Range must be [min, max] with min ≤ max');

const Weight = z.number().nonnegative();

/** How worldgen shapes the ground of a zone. All distances in metres. */
export const ZoneTerrain = z.object({
  /** Height of rolling hills (peak to trough, roughly). */
  relief: z.number().nonnegative(),
  /** 0 = smooth rolling ground, 1 = broken, bumpy ground. */
  roughness: z.number().min(0).max(1),
  /** Scattered features per km², on top of the two belts every ring has. */
  featureDensity: z.number().nonnegative(),
  /** Relative weights of the scattered feature types (and of the rough belt's segments). */
  featureMix: z.object(
    Object.fromEntries(TERRAIN_FEATURE_TYPES.map((t) => [t, Weight])) as Record<
      TerrainFeatureType,
      typeof Weight
    >,
  ),
  water: z
    .object({
      /** Half-width of the water channel. Above 4 m a watercourse counts as a river. */
      channelHalfWidth: Range,
      /** Fordable water depth. */
      shallowDepth: Range,
      /** Too deep to wade. */
      deepDepth: Range,
      /** Share of each watercourse's length that is deep. */
      deepFraction: z.number().min(0).max(1),
    })
    .refine((w) => w.shallowDepth[1] < w.deepDepth[0], {
      message: 'Shallow water must be shallower than deep water',
      path: ['deepDepth'],
    }),
  /** Gully depth. Deeper than 4 m counts as a ravine. */
  gullyDepth: Range,
  ridgeHeight: Range,
  outcropHeight: Range,
});
export type ZoneTerrain = z.infer<typeof ZoneTerrain>;

/**
 * What grows in a zone (bible → Zone rings, "Forest composition"): its tree species mix, and how
 * dense the trees, rocks and undergrowth are. Densities are per hectare (100 m × 100 m).
 */
export const ZoneVegetation = z.object({
  /** Trees per hectare. */
  treeDensity: z.number().nonnegative(),
  /** The species mix: relative weights of `tree-species`. */
  trees: z.array(z.object({ species: ref('tree-species'), weight: Weight })).min(1),
  /** Rocks per hectare. */
  rockDensity: z.number().nonnegative(),
  /** Undergrowth (ferns, shrubs, leaf drifts, fallen branches) per hectare. */
  foliageDensity: z.number().nonnegative(),
  /** Relative weights of `ground-cover` (rocks and undergrowth are drawn from their own class). */
  groundCover: z.array(z.object({ cover: ref('ground-cover'), weight: Weight })).min(1),
  /** How much of the floor is deep leaf litter, 0..1 (late autumn: high under hardwoods). */
  leafLitter: z.number().min(0).max(1),
  /** Colour of the fallen leaves. */
  litterColor: HexColor,
  /**
   * How alive the ring is (bible → Forest composition: the forest decays with distance from
   * camp): 1 = lush late summer, 0 = grey and dead. Withered rings lose their leaves, their
   * undergrowth's green and their moss. Must not rise outwards.
   */
  vitality: z.number().min(0).max(1).default(0.7),
  /**
   * The carpet of small undergrowth (ferns, grass, herbs, saplings, mushrooms): scenery only, too
   * dense to store in the world, so clients grow it cell by cell from the seed around the camera.
   */
  carpet: z
    .object({
      /** Plants per m² where it grows thickest. */
      density: z.number().nonnegative().max(3),
      /** 0 = an even cover, 1 = dense drifts with bare floor between. */
      patchiness: z.number().min(0).max(1),
      plants: z.array(z.object({ cover: ref('ground-cover'), weight: Weight })).min(1),
    })
    .optional(),
  /**
   * Dark places (bible → Forest composition): thickets of close-grown evergreens that daylight
   * never reaches. They crowd the trails, so every walk passes one.
   */
  thickets: z
    .object({
      /** Thickets per km² (at least one in the ring). */
      perKm2: z.number().positive(),
      radius: Range,
      /** Metres between trunks. */
      spacing: z.number().min(2),
      trees: z.array(z.object({ species: ref('tree-species'), weight: Weight })).min(1),
    })
    .optional(),
});
export type ZoneVegetation = z.infer<typeof ZoneVegetation>;

/**
 * How a zone looks by day (bible → Forest composition, art direction → Daylight): clear air, with
 * distance fading into haze by depth rather than a fog wall. Presentation only.
 */
export const ZoneDaylight = z.object({
  /** What the distance fades into: the far forest seen through a lot of air. */
  hazeColor: HexColor,
  /** Metres of air at which about two thirds of a thing's own colour is lost to haze. */
  hazeDistance: z.number().min(40).max(1000),
  /** Share of the night's ground fog left by day (fog is a local effect: near 0). */
  fog: z.number().min(0).max(1),
  /** Colour of direct sunlight. */
  sunColor: HexColor,
  /** Direct sun and sky light, relative to the camp's. */
  sun: z.number().min(0).max(2),
  sky: z.number().min(0).max(2),
  cloudCover: z.number().min(0).max(1),
  /** How dark closed canopy makes the ground under it (0 = none .. 1 = black). */
  shade: z.number().min(0).max(1),
  /** Colour saturation of the grade (1 = as lit). */
  saturation: z.number().min(0).max(1.5),
  /** Strength of the sun shafts through the canopy. */
  shafts: z.number().min(0).max(1),
});
export type ZoneDaylight = z.infer<typeof ZoneDaylight>;

/** Rings that do not set their own day yet (#259 Phase 2): between camp and the Bone Orchard. */
export const DEFAULT_DAYLIGHT: ZoneDaylight = {
  hazeColor: '#8d9c94',
  hazeDistance: 190,
  fog: 0.04,
  sunColor: '#ffe9c4',
  sun: 0.8,
  sky: 0.85,
  cloudCover: 0.5,
  shade: 0.85,
  saturation: 0.95,
  shafts: 0.5,
};

/**
 * How a zone's air looks at night (art direction → Zone rings and Lighting): each ring has its
 * own fog colour, and fog gets denser and the moon dimmer further from camp. The renderer blends
 * these across ring boundaries; they never affect game rules.
 */
export const ZoneAtmosphere = z.object({
  /** Hue of the moonlit fog (the art direction's ring swatch; its brightness is ignored). */
  fogColor: HexColor,
  /** Exponential fog density at ground level, per metre. */
  fogDensity: z.number().positive().max(0.5),
  /** How fast the fog thins with height, per metre (higher = fog pools low). */
  fogHeightFalloff: z.number().nonnegative().max(5),
  /** How much moonlight the fog catches, relative to the camp's look-dev fog (1 = camp). */
  fogBrightness: z.number().min(0).max(2),
  /** Fraction of the sky under cloud, 0 clear .. 1 overcast. */
  cloudCover: z.number().min(0).max(1),
  /** Moonlight strength relative to the look-dev default (1 = camp). */
  moonlight: z.number().min(0).max(1.5),
  /** The same place by day. */
  day: ZoneDaylight.default(DEFAULT_DAYLIGHT),
});
export type ZoneAtmosphere = z.infer<typeof ZoneAtmosphere>;

type ZoneFields = {
  id: string;
  ring: number;
  innerRadius: number;
  outerRadius: number;
  difficulty: Difficulty;
  lootTier: Rarity;
  chihuahuaRarityWeights: Partial<Record<Rarity, number>>;
  terrain: ZoneTerrain;
  atmosphere: ZoneAtmosphere;
  vegetation?: { vitality: number } | undefined;
};

/**
 * The rarest and the commonest chihuahua rarity a zone can produce (positive weight), as indexes
 * into `RARITIES`; null if it has none (the schema rejects that).
 */
export function chihuahuaRarityRange(
  weights: Partial<Record<Rarity, number>>,
): { lowest: number; highest: number } | null {
  const present = RARITIES.flatMap((r, i) => ((weights[r] ?? 0) > 0 ? [i] : []));
  if (present.length === 0) return null;
  return { lowest: present[0]!, highest: present[present.length - 1]! };
}

/**
 * Rings are numbered 1..N without gaps, tile the world from the camp outwards without gaps or
 * overlaps, get strictly harder with distance and never drop loot tier, chihuahua rarity or thin
 * their fog; every ring has every terrain feature type (bible Non-Negotiable #16).
 *
 * Chihuahua rarity rises with distance (bible → Zone rings, #149): neither end of a ring's range
 * of rarities (those with a positive weight) may be commoner than the ring inside it. Ranges may
 * overlap, as the bible's do (Normal in rings 1–2, Uncommon in 2–3, ...).
 */
export function checkZones(defs: readonly ZoneFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  const sorted = [...defs].sort((a, b) => a.ring - b.ring);
  sorted.forEach((zone, i) => {
    if (zone.ring !== i + 1) {
      out.push({ id: zone.id, path: ['ring'], message: `Rings must be 1..N; expected ${i + 1}` });
    }
    if (zone.outerRadius <= zone.innerRadius) {
      out.push({
        id: zone.id,
        path: ['outerRadius'],
        message: 'outerRadius must exceed innerRadius',
      });
    }
    const prev = sorted[i - 1];
    if (!prev) {
      if (zone.innerRadius !== 0) {
        out.push({ id: zone.id, path: ['innerRadius'], message: 'Ring 1 starts at the camp (0)' });
      }
      return;
    }
    if (zone.innerRadius !== prev.outerRadius) {
      out.push({
        id: zone.id,
        path: ['innerRadius'],
        message: `Ring ${zone.ring} must start where ring ${prev.ring} ends (${prev.outerRadius})`,
      });
    }
    if (DIFFICULTIES.indexOf(zone.difficulty) <= DIFFICULTIES.indexOf(prev.difficulty)) {
      out.push({
        id: zone.id,
        path: ['difficulty'],
        message: 'Difficulty must rise with each ring',
      });
    }
    if (RARITIES.indexOf(zone.lootTier) < RARITIES.indexOf(prev.lootTier)) {
      out.push({ id: zone.id, path: ['lootTier'], message: 'Loot tier must not drop outwards' });
    }
    const range = chihuahuaRarityRange(zone.chihuahuaRarityWeights);
    const prevRange = chihuahuaRarityRange(prev.chihuahuaRarityWeights);
    if (
      range &&
      prevRange &&
      (range.lowest < prevRange.lowest || range.highest < prevRange.highest)
    ) {
      out.push({
        id: zone.id,
        path: ['chihuahuaRarityWeights'],
        message:
          'Chihuahua rarity must not drop outwards (neither its commonest nor its rarest ' +
          `rarity may be below ring ${prev.ring}'s)`,
      });
    }
    if ((zone.vegetation?.vitality ?? 0) > (prev.vegetation?.vitality ?? 1)) {
      out.push({
        id: zone.id,
        path: ['vegetation', 'vitality'],
        message: 'The forest decays with distance from camp: vitality must not rise outwards',
      });
    }
    if (zone.atmosphere.fogDensity < prev.atmosphere.fogDensity) {
      out.push({
        id: zone.id,
        path: ['atmosphere', 'fogDensity'],
        message: 'Fog must not thin outwards (each ring is at least as foggy as the one inside it)',
      });
    }
  });
  for (const zone of defs) {
    for (const type of TERRAIN_FEATURE_TYPES) {
      if (!(zone.terrain.featureMix[type] > 0)) {
        out.push({
          id: zone.id,
          path: ['terrain', 'featureMix', type],
          message: `Every ring needs every terrain feature type; ${type} has no weight`,
        });
      }
    }
  }
  return out;
}

/**
 * A concentric zone ring around the camp (bible → Zone rings). Worldgen lays out terrain from
 * these; the sim answers `zoneAt(position)` with them; spawners read the rarity weights and
 * enemy tables; audio plays the ambience.
 */
const ZoneType = defineContentType(
  'zone',
  z.object({
    name: LocalizableText,
    /** 1 = the ring around camp, counting outwards. */
    ring: z.number().int().positive(),
    /** Distance from the camp centre where the ring starts and ends, in metres. */
    innerRadius: z.number().nonnegative(),
    outerRadius: z.number().positive(),
    difficulty: Difficulty,
    /** Rarity of loot found here. */
    lootTier: Rarity,
    /** Relative chance of each rarity for chihuahuas met here; missing rarities never appear. */
    chihuahuaRarityWeights: z
      .partialRecord(Rarity, z.number().nonnegative())
      .refine((w) => Object.values(w).some((v) => (v ?? 0) > 0), 'At least one positive weight'),
    /** Enemies that spawn here. */
    enemyTables: z.array(ref('enemy-table')).min(1),
    /** Ambience audio beds played here. */
    ambience: z.array(AssetRef).min(1),
    /** Ground colours the renderer blends between zones. */
    palette: z.object({
      ground: HexColor,
      groundAlt: HexColor,
      rock: HexColor,
      water: HexColor,
    }),
    terrain: ZoneTerrain,
    /** Optional: a zone without it gets no trees, rocks or undergrowth. */
    vegetation: ZoneVegetation.optional(),
    /** Points of interest per km² (at least three per ring). */
    poiDensity: z.number().nonnegative().optional(),
    /** Fog, cloud and moonlight the renderer uses here. */
    atmosphere: ZoneAtmosphere,
  }),
  { check: checkZones },
);
export default ZoneType;
export type ZoneDef = ContentOf<typeof ZoneType>;
