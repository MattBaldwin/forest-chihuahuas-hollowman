import { GAME_MODES, PHASES, SESSION_LENGTHS } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { RARITIES } from '../schema/primitives';
import { ref } from '../schema/refs';

/** Longest phase a preset may set, in seconds (a sanity bound for typos, not a design limit). */
export const MAX_PHASE_SECONDS = 60 * 60;

/**
 * How long each phase lasts, in seconds. Whole multiples of the 50 ms tick are not required:
 * the sim ends a phase on the first tick at or after its end time.
 */
export const PhaseDurations = z.strictObject(
  Object.fromEntries(
    PHASES.map((p) => [p, z.number().positive().max(MAX_PHASE_SECONDS)]),
  ) as Record<(typeof PHASES)[number], z.ZodNumber>,
);
export type PhaseDurations = z.infer<typeof PhaseDurations>;

type SessionPresetFields = {
  id: string;
  mode: (typeof GAME_MODES)[number];
  sessionLength?: (typeof SESSION_LENGTHS)[number] | undefined;
  containers?: boolean | undefined;
  downedRules?: boolean | undefined;
  crafting?: boolean | undefined;
};

/**
 * Exactly one multiplayer preset per session length (the lobby setting picks it), and exactly
 * one single-player preset, which has no session length (single player has its own pacing).
 */
export function checkSessionPresets(defs: readonly SessionPresetFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const length of SESSION_LENGTHS) {
    const matching = defs.filter((d) => d.mode === 'MULTIPLAYER' && d.sessionLength === length);
    if (matching.length !== 1) {
      out.push({
        message: `Need exactly one MULTIPLAYER preset for ${length}, found ${matching.length}`,
      });
    }
  }
  for (const d of defs) {
    if (d.mode === 'MULTIPLAYER' && d.sessionLength === undefined) {
      out.push({
        id: d.id,
        path: ['sessionLength'],
        message: 'MULTIPLAYER presets need a sessionLength',
      });
    }
    if (d.mode === 'SINGLE_PLAYER' && d.sessionLength !== undefined) {
      out.push({
        id: d.id,
        path: ['sessionLength'],
        message: 'SINGLE_PLAYER presets have no sessionLength',
      });
    }
  }
  // The lobby picks a multiplayer preset after the world exists, so they agree on containers.
  const multi = defs.filter((d) => d.mode === 'MULTIPLAYER');
  if (new Set(multi.map((d) => d.containers ?? false)).size > 1) {
    out.push({ message: 'MULTIPLAYER presets must agree on `containers`' });
  }
  if (new Set(multi.map((d) => d.downedRules ?? false)).size > 1) {
    out.push({ message: 'MULTIPLAYER presets must agree on `downedRules`' });
  }
  if (new Set(multi.map((d) => d.crafting ?? false)).size > 1) {
    out.push({ message: 'MULTIPLAYER presets must agree on `crafting`' });
  }
  const single = defs.filter((d) => d.mode === 'SINGLE_PLAYER').length;
  if (single !== 1) out.push({ message: `Need exactly one SINGLE_PLAYER preset, found ${single}` });
  return out;
}

/**
 * Where and when the zone spawner (#44) may put creatures around the players (#46). Agent's-choice
 * numbers for the balance pass.
 */
export const EnemySpawns = z.object({
  /**
   * Off by default, and in every shipped preset, until the creatures have their models (#46;
   * supervisor decision, 2026-12-25): on, stand-in bodies would hunt players in the real game.
   * Test builds turn it on for one game (Test starts → Creatures, or `?creatures=on`).
   */
  enabled: z.boolean().default(false),
  /** Except at NIGHT, nothing spawns this close to the camp, metres: Day 1 stays learnable. */
  campClearRadius: z.number().min(0).max(1000).default(80),
  /** Nothing spawns for this long after a new game starts (on Day 1), seconds. */
  graceSeconds: z.number().min(0).max(3600).default(120),
});
export type EnemySpawns = z.infer<typeof EnemySpawns>;

/**
 * Wild chihuahua encounters (#64). Every number is agent's choice for the balance pass.
 *
 * The first one is guaranteed (owner's playable test, #308: "earn a first chihuahua" within a
 * 15-minute game from scratch). In a new game it turns up within `first.withinSeconds`, in a zone of
 * ring `first.maxRing` or nearer, of `first.rarity`, and only a type with an ask the player can meet
 * there: a trial (any one works solo), or an offering made only of `first.offerableItems` (things a
 * new player can gather that near camp). The guarantee holds until that player recruits one or
 * makes one yield: if the first leaves without either, another such comes after `first.retrySeconds`
 * rather than the full cooldown. After that, each player meets one now and then.
 */
export const ChihuahuaEncounters = z.object({
  /**
   * Off by default, and in every shipped preset, until chihuahuas have their models and screens
   * (supervisor decision, 2026-12-25). Test builds turn it on for one game (Test starts →
   * Chihuahuas, or `?chihuahuas=on`).
   */
  enabled: z.boolean().default(false),
  first: z
    .object({
      withinSeconds: z.number().positive().max(3600).default(150),
      /** Nothing until this long into a new game, seconds: the player has a moment first. */
      afterSeconds: z.number().min(0).max(3600).default(30),
      maxRing: z.number().int().min(1).max(5).default(2),
      rarity: z.enum(RARITIES).default('NORMAL'),
      offerableItems: z.array(ref('item')).prefault(['item.wood', 'item.fiber', 'item.stone']),
      /** While the guarantee holds, the wait after one leaves, seconds (uniform in the range). */
      retrySeconds: z
        .object({ min: z.number().min(0).max(3600), max: z.number().min(0).max(3600) })
        .default({ min: 60, max: 90 }),
    })
    .prefault({}),
  /** After one leaves a player, the next is this long coming, seconds (uniform in the range). */
  cooldownSeconds: z
    .object({ min: z.number().min(0).max(7200), max: z.number().min(0).max(7200) })
    .default({ min: 240, max: 360 }),
  /** How far from the player it appears, metres: out of sight, near enough to hear. */
  spawnMin: z.number().positive().max(200).default(25),
  spawnMax: z.number().positive().max(200).default(45),
  /** Gone once no player is this near, metres. */
  despawnRadius: z.number().positive().max(500).default(90),
  /** The body it fights and moves with; its type's `baseStats` replace the numbers. */
  body: ref('enemy').prefault('enemy.wild-chihuahua'),
  /**
   * Sprint this close and it growls (`CREATURE_WARNED`), metres. Still this close once the warning
   * runs out and it bites; back off and it calms. A blow provokes it at once.
   */
  warnRadius: z.number().positive().max(20).default(3.5),
  warnSeconds: z.number().positive().max(10).default(1.5),
  /** It barks now and then while a player is within `barkRadius`, metres, so they can find it. */
  barkRadius: z.number().positive().max(100).default(35),
  barkEverySeconds: z.number().positive().max(120).default(8),
  /**
   * Its health never drops below this share of its maximum: there it yields and runs, and leaves
   * that player's game for the rest of the day.
   */
  yieldShare: z.number().min(0.01).max(1).default(0.25),
});
export type ChihuahuaEncounters = z.infer<typeof ChihuahuaEncounters>;

/**
 * The pace of a game: how long each phase of the `DAY → DUSK → NIGHT → DAWN` loop lasts and how
 * many days the session plans for (bible → Game structure). The sim's phase clock reads it; the
 * numbers are tunable for the balance pass without touching code.
 */
const SessionPresetType = defineContentType(
  'session-preset',
  z.object({
    mode: z.enum(GAME_MODES),
    /** The lobby's session length this preset serves (multiplayer only). */
    sessionLength: z.enum(SESSION_LENGTHS).optional(),
    /** Seconds per phase. */
    phaseSeconds: PhaseDurations,
    /** Planned days before the final assault (the clock keeps counting past it). */
    days: z.number().int().positive().max(100),
    /**
     * Lootable containers at points of interest (#37). Off in every preset until their art
     * passes review: no container is placed, offered or drawn. Test-kit, dev and test builds
     * turn them on (`SimOptions.containersOn`).
     */
    containers: z.boolean().default(false),
    /**
     * Downed, revive, bleed-out, death pack and team wipe (#42). Off in every preset until their
     * screens, markers and pack pass review: a player at 0 health is defeated and stays down, as
     * before #42. Test-kit, dev and test builds turn them on (`SimOptions.downedRulesOn`).
     */
    downedRules: z.boolean().default(false),
    /**
     * Crafting (#307). Off in every preset until the crafted items' models pass review: no recipe
     * is known or can be made. Test-kit, dev and test builds turn it on (`SimOptions.craftingOn`).
     */
    crafting: z.boolean().default(false),
    /** Creature spawning around the players (#46). */
    enemySpawns: EnemySpawns.prefault({}),
    /** Wild chihuahua encounters (#64). */
    chihuahuaEncounters: ChihuahuaEncounters.prefault({}),
  }),
  { check: checkSessionPresets },
);
export default SessionPresetType;
export type SessionPresetDef = ContentOf<typeof SessionPresetType>;

/** Seconds one full day (all four phases) lasts under `preset`. */
export function cycleSeconds(preset: Pick<SessionPresetDef, 'phaseSeconds'>): number {
  return PHASES.reduce((sum, p) => sum + preset.phaseSeconds[p], 0);
}

/** Seconds the planned days last under `preset` (the final assault comes after). */
export function sessionSeconds(preset: Pick<SessionPresetDef, 'phaseSeconds' | 'days'>): number {
  return cycleSeconds(preset) * preset.days;
}

/**
 * The preset a game runs: single player's own, or the multiplayer one for the lobby's session
 * length. Throws if the content has none (content validation guarantees exactly one).
 */
export function sessionPresetFor(
  presets: readonly SessionPresetDef[],
  mode: (typeof GAME_MODES)[number],
  sessionLength: (typeof SESSION_LENGTHS)[number],
): SessionPresetDef {
  const found = presets.find((p) =>
    mode === 'SINGLE_PLAYER'
      ? p.mode === 'SINGLE_PLAYER'
      : p.mode === 'MULTIPLAYER' && p.sessionLength === sessionLength,
  );
  if (!found) throw new Error(`No session preset for ${mode} ${sessionLength}`);
  return found;
}
