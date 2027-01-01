import { GAME_MODES, PHASES, SESSION_LENGTHS } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { RARITIES } from '../schema/primitives';
import { ref } from '../schema/refs';

/**
 * How a party member of one role fights beside its owner (#465). A member engages only within
 * `engageRadius` of its owner, and never a wild chihuahua.
 */
export const CrewTactic = z.object({
  /**
   * `THREATS`: any foe it perceives near its owner. `ATTACKERS`: only a foe going for its owner
   * (chasing or striking them), seen or not.
   */
  engage: z.enum(['THREATS', 'ATTACKERS']).default('THREATS'),
  /**
   * At night, while its owner is in the camp fire's light, it keeps in the light with them (#482):
   * it goes for a foe out in the dark only once its owner is out there too and that fight has
   * begun, or for one that comes into the light. Near the edge it stands between its owner and
   * the nearest one out there, growling. Off: it goes out for them as by day.
   */
  staysInLight: z.boolean().default(true),
  /** Metres round its owner: it takes on nothing beyond, and breaks off a chase that goes there. */
  engageRadius: z.number().positive().max(40).default(10),
  /** Of the foes it may take on: the nearest to it, or the most hurt. */
  prefer: z.enum(['NEAREST', 'WEAKEST']).default('NEAREST'),
  /**
   * Foes within `radius` metres of it go for it rather than anyone else, each for `seconds` (then
   * it lets them go: to its owner, see `foesPreferOwnerWithin`). Until its crew is let go at a foe
   * (`holdBackSeconds`) it only holds it, facing it, out of its reach, and does not bite: unless
   * its owner is down or further from it than `defendsBeyond` metres.
   */
  taunt: z
    .object({
      radius: z.number().positive().max(20),
      seconds: z.number().positive().max(60).default(6),
      defendsBeyond: z.number().positive().max(40).default(8),
    })
    .nullable()
    .default(null),
  /** Every foe it perceives is shown to its owner, and to the rest of their crew. */
  reveal: z.boolean().default(false),
  /** Below this share of its health it breaks off and keeps by its owner until healed above. */
  breakOffBelowHealth: z.number().min(0).max(1).default(0),
  /**
   * It supports, its owner leads (#465): it goes in only once its owner has struck the foe or been
   * struck by it, the foe strikes its owner or it (a taunting one: see `taunt`), or the foe has
   * stood within `standOff` of its owner, going for them, this many seconds. Until then it stands off, `standOff` metres from the foe, facing it.
   * 0: it goes in at once. The owner's blow or a blow on them lets it go at once anyway, so this
   * is only for an owner who does nothing: long enough for one who plays like a person to strike
   * first (their walk-up and first swing took longer than 1.5 s).
   */
  holdBackSeconds: z.number().min(0).max(10).default(3),
  /** How far from a foe it holds back, metres; and how near its owner a foe starts the clock. */
  standOff: z.number().min(1).max(6).default(2.5),
});
export type CrewTactic = z.infer<typeof CrewTactic>;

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
  campfire?: boolean | undefined;
  nightWaves?: boolean | undefined;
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
  if (new Set(multi.map((d) => d.campfire ?? false)).size > 1) {
    out.push({ message: 'MULTIPLAYER presets must agree on `campfire`' });
  }
  if (new Set(multi.map((d) => d.nightWaves ?? false)).size > 1) {
    out.push({ message: 'MULTIPLAYER presets must agree on `nightWaves`' });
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
  /** A player's crew once recruited (#458). Agent's choice for the balance pass. */
  crew: z
    .object({
      /**
       * Members with the same passive: `EACH` gives every one's (two Light Feet: ×1.04 twice),
       * `ONCE` counts that passive once, however many have it. Mixed parties are rewarded by Pack
       * Bond, later.
       */
      samePassive: z.enum(['EACH', 'ONCE']).default('EACH'),
      /** How far a dismissed one walks off from its owner, metres, before it is gone. */
      dismissWalkMetres: z.number().positive().max(100).default(24),
      /**
       * Members in the world (#465): each one not taken walks beside its owner as a body, follows,
       * fights and obeys. Off in every shipped preset while encounters are off; a test turns it on.
       * Every number is agent's choice for the balance pass.
       */
      inWorld: z
        .object({
          enabled: z.boolean().default(false),
          /** It keeps within this of its owner, metres, and walks back once further. */
          followRadius: z.number().positive().max(20).default(2.5),
          /** Further than this from its owner it runs, metres. */
          runBeyond: z.number().positive().max(50).default(6),
          /**
           * Left behind: further than this from its owner, metres, or no nearer for
           * `placeBackSeconds`, it is placed back beside them, behind them where they do not look.
           */
          placeBackDistance: z.number().positive().max(200).default(30),
          placeBackSeconds: z.number().positive().max(60).default(6),
          /**
           * A crew member's blows do this share of the same chihuahua's wild ones (#465: the crew
           * supports, its owner finishes). Tuned against an owner who plays like a person (a pause
           * before the first swing and between swings, a miss in four): 30 to 50 % of the damage,
           * day and night, aiming at 40 (crew-keeps-pace test). Agent's choice for the balance pass.
           */
          damageShare: z.number().min(0.1).max(2).default(0.38),
          /**
           * A foe after a crew member whose owner is within this of it, metres, goes for the owner
           * instead (#465: the owner is in the fight first); a taunt still wins. 0: never.
           */
          foesPreferOwnerWithin: z.number().min(0).max(30).default(8),
          /**
           * The crew keeps its owner's pace (#465, the owner: "be part of the fight"): a member may
           * bite only within this many seconds after its owner lands a blow or parries one (a blow
           * they take opens none: the nearest ready member springs at that foe and draws it off
           * instead, without damage). Between, it fights on without biting: circling, feinting more
           * often (`feintsPerSecondHeld`), its role's taunt still drawing a foe. With its owner down
           * it bites freely, defending them. 0: no limit.
           */
          biteWindowSeconds: z.number().min(0).max(30).default(3),
          /** How many bites one opening lets in, each by a different member, in turn. */
          bitesPerOpening: z.number().int().min(1).max(8).default(2),
          /** The least time between two bites of one opening, seconds. */
          biteGapSeconds: z.number().min(0).max(10).default(1),
          /**
           * A foe on its owner and no opening this long, seconds: one opens by itself, for one bite
           * (an owner who stands still or fumbles still has a crew in the fight). 0: never.
           */
          biteUnopenedSeconds: z.number().min(0).max(60).default(6),
          /** How often a member feints while it may not bite, per second. */
          feintsPerSecondHeld: z.number().min(0).max(5).default(0.8),
          /**
           * Of the foes after one owner and their crew, at least this share go for the owner
           * (#486, #481: the crew supports, it does not take the fight); the rest may go for the
           * crew. A taunt still wins. 0: no such rule.
           */
          foesOnOwnerAtLeast: z.number().min(0).max(1).default(0.5),
          /**
           * How each role fights (#465): its tactic as data, never a content-ID case. Every
           * value is agent's choice for the balance pass.
           */
          roles: z
            .object({
              GUARDIAN: CrewTactic.prefault({ taunt: { radius: 6 } }),
              STRIKER: CrewTactic.prefault({ engageRadius: 14, prefer: 'WEAKEST' }),
              WARDEN: CrewTactic.prefault({ engage: 'ATTACKERS', engageRadius: 6 }),
              SCOUT: CrewTactic.prefault({ reveal: true }),
              KEEPER: CrewTactic.prefault({ engageRadius: 8, breakOffBelowHealth: 0.4 }),
            })
            .prefault({}),
          /**
           * The warning (#465): a member growls toward a threat it perceives that its owner cannot
           * see, at most once in `everySeconds`. It looks for one every `checkTicks` ticks
           * (members staggered). `strength` is 1 at its owner and 0 at `reach` metres from them.
           */
          growl: z
            .object({
              everySeconds: z.number().positive().max(60).default(3),
              checkTicks: z.number().int().positive().max(40).default(5),
              reach: z.number().positive().max(200).default(30),
            })
            .prefault({}),
          /**
           * The lookout (#465): following, one member of a crew at a time turns its look (not its
           * path) by each of `turnsDegrees` in turn (positive: to its left), holding each for
           * `holdSeconds`, so its sight covers its owner's back; then the next member does. Its
           * sight goes with the look. No turns: no lookout. Agent's choice: left, behind, right,
           * 1 s each, so an open threat 8 to 10 m away outside its owner's view is growled at
           * within 4 s (3.9 s at worst with one, two or four members; 1.2 s gave 4.25 s).
           */
          lookout: z
            .object({
              turnsDegrees: z.array(z.number().min(-180).max(180)).max(8).default([90, 180, -90]),
              holdSeconds: z.number().positive().max(10).default(1),
            })
            .prefault({}),
        })
        // A member fighting within its role's reach is never taken for left behind.
        .refine((w) => Object.values(w.roles).every((t) => t.engageRadius < w.placeBackDistance), {
          message: 'every role engageRadius must be less than placeBackDistance',
        })
        .prefault({}),
    })
    .prefault({}),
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
  /** Recruiting one (#64): offerings and trials. Agent's choice; balance may change them. */
  recruit: z
    .object({
      /** How close a player must be to make an offer or start a trial, metres. */
      reach: z.number().positive().max(20).default(3),
      /** How long an offering is held out before it is taken, seconds (an interaction channel). */
      offerSeconds: z.number().positive().max(10).default(1.5),
      /** A trial fails once its player is this far from it, metres. */
      leaveRadius: z.number().positive().max(200).default(25),
      /** Players this close when a trial starts count for co-op scaling, metres. */
      helpRadius: z.number().positive().max(100).default(15),
      /** A timed trial whose content gives no duration lasts this long, seconds. */
      defaultSeconds: z.number().positive().max(600).default(45),
      /** Co-op scaling: added per player beyond the first, as a share of the solo amount. */
      coop: z
        .object({
          /** DUEL: its health. */
          duelHealth: z.number().min(0).max(4).default(0.6),
          /** Timed trials (DEFEND, ENDURE_DARK) and FOLLOW: their length. */
          seconds: z.number().min(0).max(4).default(0.25),
          /** DEFEND: how many come for it. */
          attackers: z.number().min(0).max(4).default(0.5),
        })
        .prefault({}),
      defend: z
        .object({
          /** What comes for it. */
          attacker: ref('enemy').prefault('enemy.hollowed'),
          /** How many come, solo. */
          attackers: z.number().int().min(1).max(20).default(2),
          /** How far from it they appear, metres. */
          distance: z.number().positive().max(80).default(18),
        })
        .prefault({}),
      endureDark: z
        .object({
          /** Stay this close to it, metres. */
          radius: z.number().positive().max(40).default(8),
          /** In the light or too far for this long, seconds, and it fails. */
          graceSeconds: z.number().min(0).max(30).default(2),
        })
        .prefault({}),
      follow: z
        .object({
          /** Lose sight of it, or fall this far behind, for `loseSeconds` and it fails, metres. */
          radius: z.number().positive().max(60).default(15),
          loseSeconds: z.number().positive().max(30).default(4),
          /**
           * It waits while its player is farther than this, metres. Under 12 m (the night sight
           * range without light, #45), so a player who keeps up can always see it.
           */
          waitDistance: z.number().positive().max(30).default(7),
          /** Each stretch it runs before the next, metres. */
          legMetres: z.number().positive().max(60).default(10),
        })
        .prefault({}),
    })
    .prefault({}),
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
    /**
     * The camp fire's rules (#52): fuel that burns down, a light radius that follows it, the safe
     * zone, feeding and relighting. Off in every preset until the fire's new look and its buttons
     * land: no fire is simulated and the client draws its fire as before. Test-kit builds turn it
     * on for one game (`?campfire=on`, `SimOptions.campfireOn`).
     */
    campfire: z.boolean().default(false),
    /**
     * Whether the night brings the day's Mark to camp (#51): Mark is kept and reported
     * (`MARK_CHANGED`, `DUSK_SUMMARY`), and at night a wave from it converges on camp. Off in every
     * preset until the HUD shows Mark. It needs `enemySpawns`; without it there is no wave. Test-kit
     * builds turn it on for one game (`?nightwaves=on`, `SimOptions.nightWavesOn`).
     */
    nightWaves: z.boolean().default(false),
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
