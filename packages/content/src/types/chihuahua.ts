import { PHASES } from '@fch/protocol';
import { z } from 'zod';
import { PLANNED_RECIPES } from '../planned-recipes';
import {
  defineContentType,
  type ContentOf,
  type ContentRegistry,
  type RuleViolation,
} from '../registry';
import {
  AssetRef,
  CONTENT_ID_PATTERN,
  LocalizableText,
  RARITIES,
  Rarity,
  contentTypeOf,
  type ContentId,
} from '../schema/primitives';
import { ref } from '../schema/refs';
import { StatModifier } from './item';

/*
 * Chihuahuas: the ancient guardians players recruit (bible → Chihuahuas, Lore and cast).
 * One definition per type (`chihuahua.mohawk`); a recruited chihuahua is an instance of a type
 * with a player-given name, level and bond, which live in `@fch/sim`, not here.
 *
 * Every enum below is part of the shared content contract: later issues extend them by
 * appending values; never rename or remove one.
 */

/** Party roles (bible → Chihuahuas). Pack Bond rewards a party with diverse roles. */
export const CHIHUAHUA_ROLES = ['GUARDIAN', 'STRIKER', 'WARDEN', 'SCOUT', 'KEEPER'] as const;
export const ChihuahuaRole = z.enum(CHIHUAHUA_ROLES);
export type ChihuahuaRole = z.infer<typeof ChihuahuaRole>;

/** Fewest types the roster must have of each rarity and each role (issue #62). */
export const MIN_TYPES_PER_RARITY = 2;
export const MIN_TYPES_PER_ROLE = 2;

/**
 * How many equipment slots (collar, harness, charm) a type may have at each rarity, inclusive.
 * The count scales with rarity (bible → Chihuahuas): a rarer type never has fewer slots.
 */
export const EQUIPMENT_SLOTS_BY_RARITY: Readonly<Record<Rarity, readonly [number, number]>> = {
  NORMAL: [1, 1],
  UNCOMMON: [1, 2],
  RARE: [2, 2],
  EPIC: [2, 3],
  LEGENDARY: [3, 3],
};

/**
 * A reference to content whose type a later issue defines: `ability` (#67), `camp-job` (#72)
 * and `recipe` (#73). Until that type exists the ID is checked for format and namespace only.
 * Once it exists, `tests/chihuahuas.test.ts` requires every referenced ID to be defined, so the
 * roster can never point at an ability, job or recipe that was not built.
 */
export const PENDING_REF_TYPES = ['ability', 'camp-job', 'recipe'] as const;
export type PendingRefType = (typeof PENDING_REF_TYPES)[number];

export function pendingRef<const T extends PendingRefType>(type: T) {
  return z
    .string()
    .superRefine((id, ctx) => {
      if (!CONTENT_ID_PATTERN.test(id)) {
        ctx.addIssue({ code: 'custom', message: `"${id}" is not a valid content ID` });
      } else if (contentTypeOf(id) !== type) {
        ctx.addIssue({ code: 'custom', message: `"${id}" must reference a "${type}"` });
      }
    })
    .transform((id) => id as ContentId);
}

/**
 * Environmental conditions (bible → Camp tiers: rain, fog, new moon, wind). A spawn rule that
 * lists conditions needs all of them at once.
 */
export const SPAWN_CONDITIONS = ['RAIN', 'FOG', 'NEW_MOON', 'WIND'] as const;
export const SpawnCondition = z.enum(SPAWN_CONDITIONS);
export type SpawnCondition = z.infer<typeof SpawnCondition>;

const Phase = z.enum(PHASES);

/** A kebab-case flag the story or a quest sets, e.g. `heard-the-bells`. */
const FlagName = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Flags are kebab-case, e.g. "heard-the-bells"');

/**
 * Where and when a wild chihuahua of this type can be met. The encounter spawner (#64) also
 * applies the zone's `chihuahuaRarityWeights`, so the zone must allow the type's rarity.
 */
export const SpawnRule = z.object({
  zone: ref('zone'),
  /** Relative weight among the types of the same rarity that can appear here. */
  weight: z.number().positive(),
  /** Phases of the day it can be met in. */
  phases: z
    .array(Phase)
    .min(1)
    .default([...PHASES]),
  /** Conditions that must all hold. Empty: any weather. */
  conditions: z.array(SpawnCondition).default([]),
  /** A story or quest flag that must be set first. */
  requiresFlag: FlagName.optional(),
});
export type SpawnRule = z.infer<typeof SpawnRule>;

/** What a trial asks of the player (bible: chihuahuas are earned through a trial). */
export const TRIAL_CHALLENGES = [
  /** Beat the chihuahua in a fair fight without knocking it out. */
  'DUEL',
  /** Keep it alive against the forest for `durationSeconds`. */
  'DEFEND',
  /** Stand outside the firelight with it for `durationSeconds`. */
  'ENDURE_DARK',
  /** Follow it through the trees without losing sight of it. */
  'FOLLOW',
] as const;
export const TrialChallenge = z.enum(TRIAL_CHALLENGES);
export type TrialChallenge = z.infer<typeof TrialChallenge>;

/** How a type is earned (bible: an offering, a trial, or purification). Data for #64 and #71. */
export const RecruitmentMethod = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('OFFERING'),
    /** Items given all at once. A wrong offer provokes it. */
    items: z.array(z.object({ item: ref('item'), count: z.number().int().positive() })).min(1),
  }),
  z.object({
    kind: z.literal('TRIAL'),
    challenge: TrialChallenge,
    /** For timed challenges. */
    durationSeconds: z.number().positive().optional(),
  }),
  /** Purify a Hollowed chihuahua of this type. Any taken chihuahua can also be purified (#71). */
  z.object({ kind: z.literal('PURIFY') }),
]);
export type RecruitmentMethod = z.infer<typeof RecruitmentMethod>;
export const RECRUITMENT_KINDS = ['OFFERING', 'TRIAL', 'PURIFY'] as const;

/**
 * A type's own numbers before level, bond and gear. Agent's choice; balance may change them.
 * For scale, a player walks at 3.6 m/s and sprints at 6.4 m/s.
 */
export const ChihuahuaStats = z.object({
  health: z.number().positive(),
  /** Hit points per bite. */
  damage: z.number().positive(),
  /** Bites per second. */
  attackSpeed: z.number().positive(),
  /** Running speed, metres per second. */
  moveSpeed: z.number().positive(),
  /** Flat damage reduction. */
  armor: z.number().nonnegative(),
  /** How far it notices threats, metres. */
  senseRadius: z.number().positive(),
});
export type ChihuahuaStats = z.infer<typeof ChihuahuaStats>;

/**
 * The party upgrade the owner gets while this chihuahua is in the party and not taken. Uses the
 * same modifier shape as gear, so one aggregation serves both (#65).
 */
export const Passive = z.object({
  name: LocalizableText,
  description: LocalizableText,
  modifiers: z.array(StatModifier).min(1),
});
export type Passive = z.infer<typeof Passive>;

/** The longest line a chihuahua says, in characters: their voice is short and clipped. */
export const MAX_LINE_LENGTH = 48;

/** True if `line` would pass the voice lint: no lowercase letters, short. */
export function isChihuahuaVoice(line: string): boolean {
  return line === line.toLocaleUpperCase('en') && line.length <= MAX_LINE_LENGTH;
}

/**
 * A line of chihuahua speech. Every translation must also be ALL CAPS and short (bible
 * Non-Negotiable #15: chihuahuas speak in ALL CAPS, short and clipped).
 */
export const ChihuahuaLine = LocalizableText.superRefine((text, ctx) => {
  const variants = typeof text === 'string' ? [text] : Object.values(text);
  for (const line of variants) {
    if (line !== line.toLocaleUpperCase('en')) {
      ctx.addIssue({ code: 'custom', message: `Chihuahua lines are ALL CAPS: "${line}"` });
    }
    if (line.length > MAX_LINE_LENGTH) {
      ctx.addIssue({
        code: 'custom',
        message: `Chihuahua lines are short (≤ ${MAX_LINE_LENGTH} characters): "${line}"`,
      });
    }
  }
});

const Lines = z.array(ChihuahuaLine);

/** When each group of lines is said. Systems pick a line from the group they need. */
export const Dialogue = z.object({
  /** When a player first meets it in the wild. */
  greeting: Lines.min(1),
  /** On joining a party. */
  recruited: Lines.min(1),
  /** Now and then while following its owner. */
  idle: Lines.min(1),
  /** The Hollowman or his minions are near. */
  danger: Lines.min(1),
  /** At the goodbye at the forest's edge (bible → Ending). */
  farewell: Lines.min(1),
  /** In a fight. */
  combat: Lines.default([]),
  /** Knocked out or badly hurt. */
  hurt: Lines.default([]),
  /** Dusk falls. */
  dusk: Lines.default([]),
});
export type Dialogue = z.infer<typeof Dialogue>;
export const DIALOGUE_CONTEXTS = Object.keys(Dialogue.shape) as (keyof Dialogue)[];

const Hex = z.string().regex(/^#[0-9a-f]{6}$/, 'A colour is six lowercase hex digits: "#a0673a"');

/**
 * How a type wears the shared chihuahua body (#63): its coat and its eyes. How big that body is
 * is the type's `size`, because its collision follows it.
 */
export const ChihuahuaLook = z.object({
  coat: z.object({
    base: Hex,
    /** Belly, chest, muzzle, paws and the spots over the eyes. */
    light: Hex,
    /** Ear backs, the line down the back, tail tip and round the eyes. */
    dark: Hex,
    /** Inside the ears and mouth. */
    skin: Hex,
  }),
  /** The colour the eyes glow. */
  eyes: Hex,
});
export type ChihuahuaLook = z.infer<typeof ChihuahuaLook>;

/** The shared body at size 1, metres: to the shoulder, to the ear tips, and round its trunk. */
export const CHIHUAHUA_BODY = { shoulder: 0.234, height: 0.41, radius: 0.09 } as const;
/** Real-life chihuahua size at the shoulder, metres (bible → Lore and cast). */
export const SHOULDER_HEIGHT = [0.2, 0.25] as const;

/** A type's body in metres: what collision uses, so it always matches what is drawn. */
export function chihuahuaBody(size: number): { shoulder: number; height: number; radius: number } {
  return {
    shoulder: CHIHUAHUA_BODY.shoulder * size,
    height: CHIHUAHUA_BODY.height * size,
    radius: CHIHUAHUA_BODY.radius * size,
  };
}

type ChihuahuaRuleFields = {
  id: string;
  size: number;
  rarity: Rarity;
  role: ChihuahuaRole;
  equipmentSlots: number;
};

/** Roster-wide rules: every rarity and role covered, slot counts that scale with rarity. */
export function checkChihuahuas(defs: readonly ChihuahuaRuleFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const rarity of RARITIES) {
    const n = defs.filter((d) => d.rarity === rarity).length;
    if (n < MIN_TYPES_PER_RARITY) {
      out.push({ message: `${rarity} has ${n} type(s); needs at least ${MIN_TYPES_PER_RARITY}` });
    }
  }
  for (const role of CHIHUAHUA_ROLES) {
    const n = defs.filter((d) => d.role === role).length;
    if (n < MIN_TYPES_PER_ROLE) {
      out.push({ message: `${role} has ${n} type(s); needs at least ${MIN_TYPES_PER_ROLE}` });
    }
  }
  for (const def of defs) {
    const { shoulder } = chihuahuaBody(def.size);
    if (shoulder < SHOULDER_HEIGHT[0] || shoulder > SHOULDER_HEIGHT[1]) {
      out.push({
        id: def.id,
        path: ['size'],
        message: `${(shoulder * 100).toFixed(1)} cm at the shoulder; the bible says 20–25 cm`,
      });
    }
    const [min, max] = EQUIPMENT_SLOTS_BY_RARITY[def.rarity];
    if (def.equipmentSlots < min || def.equipmentSlots > max) {
      out.push({
        id: def.id,
        path: ['equipmentSlots'],
        message: `${def.rarity} types have ${min === max ? min : `${min}–${max}`} slot(s)`,
      });
    }
  }
  return out;
}

const ChihuahuaType = defineContentType(
  'chihuahua',
  z.object({
    /** The type's name ("Mohawk"). Each recruited chihuahua also gets a player-given name. */
    name: LocalizableText,
    /** One or two sentences of lore for the party panel and the codex. */
    description: LocalizableText,
    rarity: Rarity,
    role: ChihuahuaRole,
    baseStats: ChihuahuaStats,
    passive: Passive,
    /** Its active ability (#67). */
    ability: pendingRef('ability'),
    /** The job it does when left at camp at dusk (#72). */
    campJob: pendingRef('camp-job'),
    /** Recipes that need this type in the crafter's party (#73). */
    craftingUnlocks: z.array(pendingRef('recipe')).default([]),
    /** Collar, harness and charm slots it opens (see `EQUIPMENT_SLOTS_BY_RARITY`). */
    equipmentSlots: z.number().int().min(1).max(3),
    spawn: z.array(SpawnRule).min(1),
    /** Ways to earn it; any one works. */
    recruitment: z.array(RecruitmentMethod).min(1),
    dialogue: Dialogue,
    /** Its model: the shared chihuahua body with this type's coat, collar glow and eyes. */
    model: AssetRef,
    /** How it wears that body. Types without one yet wear the Standard's (#63). */
    look: ChihuahuaLook.optional(),
    /** Its size against the shared body (`CHIHUAHUA_BODY`): looks, stride and collision. */
    size: z.number().positive().default(1),
  }),
  { check: checkChihuahuas },
);
export default ChihuahuaType;
export type ChihuahuaDef = ContentOf<typeof ChihuahuaType>;

/**
 * Pending references that point at nothing, for content types that now exist. Empty until #67
 * or #72 add `ability` or `camp-job`; from then on every ID the roster names must be defined.
 * `recipe` exists since #307: the recipes #73 is to build (`PLANNED_RECIPES`, #73) are skipped
 * until then. Checked by `tests/chihuahuas.test.ts`.
 */
export function danglingPendingRefs(registry: ContentRegistry): string[] {
  const types = new Set(registry.typeNames());
  const out: string[] = [];
  for (const def of registry.all(ChihuahuaType)) {
    for (const id of [def.ability, def.campJob, ...def.craftingUnlocks]) {
      if (id in PLANNED_RECIPES) continue;
      if (types.has(contentTypeOf(id)) && !registry.has(id)) out.push(`${def.id} → ${id}`);
    }
  }
  return out;
}
