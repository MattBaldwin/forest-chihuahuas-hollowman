import { DAMAGE_TYPES, STATUS_EFFECTS } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { AssetRef, CONTENT_ID_PATTERN, LocalizableText, contentTypeOf } from '../schema/primitives';
import { ref } from '../schema/refs';
import { ItemStat } from './item';

/*
 * Enemies (#44, bible → Minions): a creature's fighting numbers, how it thinks, what it notices and
 * how it answers light. The sim's AI framework runs every enemy from these fields alone: no system
 * branches on an enemy's id, so a new creature is a new file here plus its model.
 *
 * Distances are metres, times milliseconds or seconds as named, angles degrees.
 */

/**
 * How an enemy answers light (bible → Campfire rule, "Light and fire are weapons"). The level is
 * the light from sources (fires, lanterns, flashlights) at the enemy, 0–1; daylight never counts,
 * so a creature that avoids light still walks the forest by day.
 *
 * - `NONE`: light changes nothing.
 * - `AVOID`: never steps where the level reaches `threshold`, and backs out of light it is caught
 *   in. The campfire rule is this response against the fire's light.
 * - `STUNNED_BY`: light at or over `threshold` stuns it for `stunMs`, then it cannot be stunned
 *   again for `cooldownMs`.
 * - `VULNERABLE_ONLY_IN`: blows do no damage unless the level reaches `threshold`.
 */
export const LIGHT_RESPONSES = ['NONE', 'AVOID', 'STUNNED_BY', 'VULNERABLE_ONLY_IN'] as const;
export type LightResponseKind = (typeof LIGHT_RESPONSES)[number];

const Threshold = z.number().min(0).max(1);

export const LightResponse = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('NONE') }),
  z.object({ kind: z.literal('AVOID'), threshold: Threshold.default(0.25) }),
  z.object({
    kind: z.literal('STUNNED_BY'),
    threshold: Threshold.default(0.5),
    stunMs: z.number().int().min(50).max(20_000),
    cooldownMs: z.number().int().min(0).max(60_000).default(4000),
  }),
  z.object({ kind: z.literal('VULNERABLE_ONLY_IN'), threshold: Threshold.default(0.25) }),
]);
export type LightResponse = z.infer<typeof LightResponse>;

/** What an enemy notices (#44). Agent's choice defaults; each creature tunes its own. */
export const Perception = z.object({
  /** How far it sees a fully lit target. */
  sightRange: z.number().positive().max(200).default(25),
  /** Half the width of its view, degrees (90: everything in front). */
  sightHalfAngleDegrees: z.number().min(1).max(180).default(60),
  /** Within this distance it notices a target in any direction, seen or not (a sense of presence). */
  nearSenseRadius: z.number().min(0).max(20).default(2),
  /**
   * Sight range against a target in darkness, as a share of `sightRange`. The range grows with
   * the light at the target to the full range at level 1, so a lit flashlight gives a player away.
   */
  darkSightFactor: z.number().min(0).max(1).default(0.35),
  /** Noises heard up to their own radius times this (1: as loud as the noise says). */
  hearing: z.number().min(0).max(4).default(1),
  /** Awareness gained per second while a target is plainly seen (0–1 scale). */
  awarenessRise: z.number().positive().max(20).default(1.5),
  /** Awareness lost per second with nothing to go on. */
  awarenessDecay: z.number().positive().max(20).default(0.25),
  /** How long it keeps going to a target's last known place after losing it, seconds. */
  memorySeconds: z.number().min(0).max(120).default(8),
});
export type Perception = z.infer<typeof Perception>;

/**
 * A thief (#50: Snot Meat; bible → Minions, camp tier 3). Calm, it goes for the camp's caches (the
 * stash) instead of a fight: it takes one item, the first of `prefers` the cache holds or else any,
 * then runs to the darkest walkable spot it finds at least `escapeDistance` from the cache and is
 * gone with it. A player who touches it, or a blow, makes it drop what it carries and flee. It
 * says `lines` (shown as speech bubbles): `sneak` as it slithers on after being watched, `steal`
 * on a theft, `caught` when it is made to drop one.
 */
export const Thief = z.object({
  /** Items it takes first, in order (fuel, marshmallows); then anything the cache holds. */
  prefers: z.array(ref('item')).default([]),
  /** It takes from a cache whose edge is this close to its centre, metres. */
  reach: z.number().positive().max(5).default(1),
  /** A player's body this close to its centre makes it drop what it carries and flee, metres. */
  contactRadius: z.number().positive().max(5).default(0.6),
  /** How far from the cache its hideout must be, metres. */
  escapeDistance: z.number().positive().max(200).default(25),
  /** Pause between raids after a failed one (dropped, or the cache was empty), seconds. */
  raidCooldownSeconds: z.number().min(0).max(600).default(20),
  /** Seconds between two of its `sneak` lines, at the least. */
  sneakLineSeconds: z.number().min(0).max(600).default(8),
  lines: z
    .object({
      sneak: z.array(LocalizableText).default([]),
      steal: z.array(LocalizableText).default([]),
      caught: z.array(LocalizableText).default([]),
    })
    .prefault({}),
});
export type Thief = z.infer<typeof Thief>;

/**
 * How an enemy behaves (#44): the parameters every AI state reads. Agent's choice defaults.
 *
 * `movesOnlyWhenUnseen` is the stalker rule (Bark Skins, Snot Meat: bible → Minions): it freezes
 * while any player looks at it.
 */
export const EnemyAi = z.object({
  /**
   * `HUNTER` chases what it notices; `WARY` only investigates and keeps its distance; `GUARDED`
   * holds its ground and watches what it notices, and fights only a foe that provokes it (#64:
   * wild chihuahuas), for `provokedSeconds`, then goes home.
   */
  temperament: z.enum(['HUNTER', 'WARY', 'GUARDED']).default('HUNTER'),
  /** How long a `GUARDED` one fights whoever provoked it, seconds (a hit, or ignoring a warning). */
  provokedSeconds: z.number().positive().max(300).default(15),
  /** Wanders this far from where it spawned when nothing has its attention (0: stands guard). */
  patrolRadius: z.number().min(0).max(100).default(10),
  /** Gives up a chase and goes home past this distance from home. */
  leashRadius: z.number().positive().max(300).default(45),
  /** Flees once its health falls to this share of its maximum (0: never). */
  fleeBelowHealth: z.number().min(0).max(1).default(0),
  /**
   * Attacks when the target's body is this close to its centre. Never further than its weapon
   * reaches (the REACH stat plus the moveset's hit radius); absent: as far as the weapon reaches.
   */
  attackRange: z.number().positive().max(10).optional(),
  /** Share of attacks that are heavy (the rest are light). */
  heavyAttackShare: z.number().min(0).max(1).default(0.25),
  /** Pause between attacks, ms, after one ends. */
  attackCooldownMs: z.number().int().min(0).max(10_000).default(600),
  /** How fast its body turns when not attacking, degrees per second. */
  turnRateDegrees: z.number().positive().max(1440).default(300),
  /**
   * How fast it can still turn toward its target during an attack's wind-up, degrees per second.
   * Once the strike begins it turns no more until the attack ends: it commits, and the client
   * animates a body that tracks, then swings, never one that snaps to face (#310).
   */
  attackTurnRateDegrees: z.number().min(0).max(1440).default(120),
  /**
   * When it first notices a target and gives chase, it calls the others of its faction within
   * this distance, and they come for the same target at once (#46: packs). 0: it hunts alone.
   * Called ones do not call further, so one cry rouses one pack, not the forest.
   */
  alertRadius: z.number().min(0).max(60).default(0),
  /** Freezes while any player looks at it (the stalker rule). */
  movesOnlyWhenUnseen: z.boolean().default(false),
  /**
   * Still strikes a foe within reach while held by being watched or pinned (#48: a stalker that
   * reached the edge of a player's view in cover waits there, and strikes whoever walks up to it).
   * It never moves while held either way.
   */
  strikesWhileHeld: z.boolean().default(false),
  /**
   * Other enemies never notice or chase it (#64: a wild chihuahua is no quarry for the Hollowed; it
   * cannot be beaten, so a fight with one would never end).
   */
  ignoredByEnemies: z.boolean().default(false),
  /** Held in place, as if watched, while it has any of these statuses (#48: `REVEALED`). */
  heldBy: z.array(z.enum(STATUS_EFFECTS)).default([]),
  /** Deepest water it wades into, metres (0: keeps out of water). */
  maxWadeDepth: z.number().min(0).max(5).default(0.5),
  /** It raids the camp's caches instead of hunting (#50); absent: it does not steal. */
  thief: Thief.optional(),
  /**
   * A swarmer (#49): while chasing, it runs not at its target but at its own place on a ring
   * `spread` metres around it, so a pack closes in from every side.
   */
  swarm: z.object({ spread: z.number().positive().max(10).default(1.4) }).optional(),
  /**
   * A shrieker (#49): when it first gives chase it shrieks. Every calm enemy of its faction within
   * `radius` gives chase too, a noise of `noiseRadius` goes out, and each player within `radius`
   * is told (`ENEMY_SHRIEKED`, with `dread` for the Dread meter to take up). At most once each
   * `cooldownSeconds`.
   */
  shriek: z
    .object({
      radius: z.number().positive().max(80).default(25),
      noiseRadius: z.number().min(0).max(80).default(20),
      cooldownSeconds: z.number().min(0).max(600).default(12),
      dread: z.number().min(0).max(1).default(0.15),
    })
    .optional(),
});
export type EnemyAi = z.infer<typeof EnemyAi>;

/** Seconds `[min, max]`, min ≤ max. */
const SecondsRange = z
  .tuple([z.number().min(0).max(600), z.number().min(0).max(600)])
  .refine(([min, max]) => min <= max, 'Range must be [min, max] with min ≤ max');

/**
 * How a building's stalker hunts (#485). The rule that matters most: it catches nobody it has not
 * warned at least `warnSeconds` before (heard waking, coming in, or near).
 */
export const StalkerRules = z.object({
  /** From the task starting to it being heard outside, seconds. */
  wakeAfterSeconds: z.number().min(0).max(120).default(6),
  /** From being heard outside to coming in by the door, seconds (at least `warnSeconds`). */
  arriveSeconds: z.number().min(0).max(60).default(4),
  /** It hears a player running (sprinting) this near, through walls, metres. */
  hearRadius: z.number().positive().max(40).default(12),
  /** A player this near hears it close (a `NEAR` warning), metres. */
  nearRadius: z.number().positive().max(40).default(9),
  /** The least warning before a catch, seconds. */
  warnSeconds: z.number().positive().max(30).default(2.5),
  /** Looking round a room, seconds. */
  searchSeconds: z.number().min(0).max(60).default(5),
  /** The share of rooms it searches where it stops at a hiding place, 0–1. */
  stopAtHideShare: z.number().min(0).max(1).default(0.5),
  /** Standing at a hiding place, seconds. */
  stopSeconds: z.number().min(0).max(30).default(3),
  /** After someone peeks while it stands there, the time to stop peeking before it is caught. */
  leanSeconds: z.number().positive().max(10).default(1),
  /**
   * From its second search of a visit on: the share of its rounds that take it to the room where
   * someone hides, where it stands at their hiding place (breathing, a hand on the curtain), 0–1.
   * It never catches someone who keeps still.
   */
  lingerShare: z.number().min(0).max(1).default(0.7),
  /** How long it stands there, seconds `[min, max]`. */
  lingerSeconds: SecondsRange.default([3, 5]),
  /** After this long inside, over the whole hunt, it comes back sooner (`lateReturnAfter`). */
  lateAfterSeconds: z.number().min(0).max(900).default(90),
  /** Gone, late in the hunt, it comes back after this long, seconds `[min, max]`. */
  lateReturnAfter: SecondsRange.default([15, 25]),
  /** Inside with no one seen for this long, it leaves, seconds `[min, max]`. */
  leaveAfter: SecondsRange.default([20, 35]),
  /** Gone, it comes back after this long while the task is not done, seconds `[min, max]`. */
  returnAfter: SecondsRange.default([25, 50]),
  /** A held task's noise cuts the time to its return by this share per second held, 0–1. */
  drawnBackPerHeldSecond: z.number().min(0).max(1).default(0.04),
  /** Hearing someone run inside, it comes to the sound at a run, not a walk (#485). */
  runsToRunning: z.boolean().default(false),
  /** It catches a player within this reach, metres. */
  catchRange: z.number().positive().max(5).default(1.1),
  /** Losing sight of whoever it chases for this long, it searches where they were, seconds. */
  loseAfterSeconds: z.number().positive().max(30).default(2),
  /** A step heard through walls every this many metres it walks (`STALKER_STEP`). */
  stepMetres: z.number().positive().max(5).default(0.9),
});
export type StalkerRules = z.infer<typeof StalkerRules>;

const EnemyType = defineContentType(
  'enemy',
  z.object({
    name: LocalizableText,
    /** Its model (rigged GLB under assets). */
    model: AssetRef,
    /** Fighters on different factions are hostile; players are `PLAYERS`. */
    faction: z.string().min(1).default('HOLLOW'),
    healthMax: z.number().positive().max(100_000),
    /** Stamina pool for blocks and dodges; the movement config's if absent. */
    staminaMax: z.number().positive().max(1000).optional(),
    /** Weapon and body numbers (item stat names); anything absent is the unarmed base. */
    stats: z.partialRecord(ItemStat, z.number().finite()).default({}),
    /** How it attacks; the configured unarmed moveset if absent. */
    moveset: ref('moveset').optional(),
    /** Flat physical damage reduction. */
    armor: z.number().min(0).max(1000).default(0),
    /** Share of each damage type ignored (1 = immune, negative = weak). */
    resist: z.partialRecord(z.enum(DAMAGE_TYPES), z.number().min(-4).max(1)).default({}),
    /** Its body: the hit capsule, and the collision capsule it walks with. */
    body: z
      .object({
        radius: z.number().min(0.1).max(3).default(0.35),
        height: z.number().min(0.3).max(8).default(1.8),
      })
      .prefault({}),
    walkSpeed: z.number().positive().max(15).default(1.6),
    runSpeed: z.number().positive().max(20).default(4.2),
    /** Tier for kill XP (#43; 1 = easiest). */
    xpTier: z.number().int().min(1).max(10),
    /** How violence shows on it (#40); the fallback profile if absent. */
    goreProfile: ref('gore-profile').optional(),
    /**
     * What it drops (#37). The `loot-table` type arrives with #37: until then the ID is checked for
     * its form and type only, and #37 makes this a full `ref('loot-table')`.
     */
    loot: z
      .string()
      .refine((id) => CONTENT_ID_PATTERN.test(id) && contentTypeOf(id) === 'loot-table', {
        message: 'loot must be a "loot-table" content ID',
      })
      .optional(),
    /**
     * What it passes for while idle (#48): the client draws it as this until it attacks or a
     * `droppedBy` status is on it. Absent: it looks like what it is.
     */
    disguise: z
      .object({
        as: z.enum(['TREE']),
        droppedBy: z.array(z.enum(STATUS_EFFECTS)).default([]),
      })
      .optional(),
    /**
     * Weak to area attacks (#49): a blow whose swing is at least `minArcDegrees` wide (a sweep
     * that catches several at once) does `multiplier` times its damage.
     */
    areaWeakness: z
      .object({
        minArcDegrees: z.number().positive().max(360).default(80),
        multiplier: z.number().min(1).max(10).default(2),
      })
      .optional(),
    /**
     * A flier (#47: Needle Crows). It has no feet: it sits on a perch in the canopy (a tree
     * species' perch with `perchTag`; with none in reach, it hovers `hoverHeight` above its home),
     * dives onto someone beneath it, strikes once and climbs back to a perch. It flies straight,
     * over everything: no path finding. Omitted: it walks.
     */
    flight: z
      .object({
        /** The tree-species perch tag it sits on. */
        perchTag: z
          .string()
          .regex(/^[a-z][a-z0-9-]*$/)
          .default('crow'),
        /** How far from home it looks for a perch, metres. */
        perchRadius: z.number().positive().max(100).default(30),
        /** Where it waits with no perch in reach: this high above its home, metres. */
        hoverHeight: z.number().positive().max(40).default(8),
        /** Flying to a perch, metres a second. */
        flySpeed: z.number().positive().max(40).default(6),
        /** Diving, metres a second. */
        diveSpeed: z.number().positive().max(60).default(14),
        /** Climbing back after a dive, metres a second. */
        climbSpeed: z.number().positive().max(40).default(5),
        /** It dives at someone it is alert to within this far across the ground, metres. */
        diveRadius: z.number().positive().max(40).default(6),
        /** Rest on the perch between dives, seconds. */
        diveCooldownSeconds: z.number().min(0).max(120).default(6),
        /** A dive that has not struck by then gives up and climbs, seconds. */
        diveTimeoutSeconds: z.number().positive().max(20).default(3),
      })
      .optional(),
    /**
     * The campfire rule (#52; bible: "the Hollowman and his minions cannot enter firelight"). It
     * never paths into the burning fire's safe zone, and anything inside as the zone grows leaves
     * it by the shortest way out. False: the fire means nothing to it (a wild chihuahua).
     */
    fearsFire: z.boolean().default(false),
    /**
     * It cannot be killed (#485: a building's stalker): blows land and stagger, but its health
     * never drops below its maximum. The sim's existing health floor, set at its full health.
     */
    unkillable: z.boolean().default(false),
    /**
     * A building's stalker (#485): the numbers of its hunt. It walks (`walkSpeed`) and chases
     * (`runSpeed`); a building names which enemy stalks it. Absent: not a stalker.
     */
    stalker: StalkerRules.optional(),
    ai: EnemyAi.prefault({}),
    perception: Perception.prefault({}),
    light: LightResponse.default({ kind: 'NONE' }),
  }),
  { check: checkEnemies },
);
export default EnemyType;
export type EnemyDef = ContentOf<typeof EnemyType>;

type EnemyFields = {
  id: string;
  walkSpeed: number;
  runSpeed: number;
  ai: { patrolRadius: number; leashRadius: number };
  stalker?: { arriveSeconds: number; warnSeconds: number } | undefined;
};

/** A run is no slower than a walk, and the leash reaches past the patrol. */
export function checkEnemies(defs: readonly EnemyFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const def of defs) {
    if (def.runSpeed < def.walkSpeed) {
      out.push({ id: def.id, path: ['runSpeed'], message: 'runSpeed must be at least walkSpeed' });
    }
    // Heard outside, it comes in no sooner than the warning it must give (#485).
    if (def.stalker && def.stalker.arriveSeconds < def.stalker.warnSeconds) {
      out.push({
        id: def.id,
        path: ['stalker', 'arriveSeconds'],
        message: 'arriveSeconds must be at least warnSeconds',
      });
    }
    if (def.ai.leashRadius <= def.ai.patrolRadius) {
      out.push({
        id: def.id,
        path: ['ai', 'leashRadius'],
        message: 'leashRadius must be greater than patrolRadius',
      });
    }
  }
  return out;
}
