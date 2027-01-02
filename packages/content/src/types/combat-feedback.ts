import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { HexColor } from '../schema/appearance';
import { BlowSounds, STRIKES, STRUCK, Strikes } from '../schema/blows';
import { ref } from '../schema/refs';
import { BLOOD_LEVELS } from './gore-policy';

/** A size on the screen, in CSS pixels (what a player sees, whatever the pixel ratio). */
const ScreenPx = z.number().min(0).max(400);

/** The smallest on-screen width of a blood droplet, by the blood level a moment is shown at. */
/** A brief additive flash, sized on the screen. */
const Flash = z.object({
  /** Its widest diameter on the screen. */
  px: ScreenPx,
  /** How long it lasts (s). */
  seconds: z.number().positive().max(1),
  color: HexColor,
  /** Brightness (linear, unexposed); above 1 the bloom picks it up. */
  strength: z.number().min(0).max(8),
});

const BloodMinPx = z.object({
  MINIMAL: ScreenPx,
  LIGHT: ScreenPx,
  FULL: ScreenPx,
});

type ByLevel = Record<'MINIMAL' | 'LIGHT' | 'FULL', number>;
type CombatFeedbackFields = {
  id: string;
  bloodMinPx: ByLevel;
  mistMinPx: ByLevel;
  adultDrops?: { smallMinPx: number; smallMaxPx: number };
};

/** Where blows have sounds, every pair of what strikes and what is struck has one, and only one (#487). */
export function checkBlowSounds(
  defs: readonly { id: string; sounds?: { blows: readonly BlowSounds[] } | undefined }[],
): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const { id, sounds } of defs) {
    if (!sounds || sounds.blows.length === 0) continue;
    for (const strikes of STRIKES)
      for (const struck of STRUCK) {
        const n = sounds.blows.filter(
          (b) => b.strikes.includes(strikes) && b.struck.includes(struck),
        ).length;
        if (n !== 1)
          out.push({
            id,
            path: ['sounds', 'blows'],
            message: `${strikes} on ${struck} has ${n} sounds, not one`,
          });
      }
  }
  return out;
}

/**
 * One combat-feedback definition per game (presentation reads the only one), and a lower blood
 * level never shows bigger droplets than a higher one: the floor makes blood readable, it never
 * turns a light spatter (the teen gore policy's) into more than the level allows.
 */
export function checkCombatFeedback(defs: readonly CombatFeedbackFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  if (defs.length !== 1) {
    out.push({ message: `Need exactly one combat-feedback, found ${defs.length}` });
  }
  const levels = BLOOD_LEVELS.filter((l) => l !== 'NONE');
  for (const def of defs) {
    if (def.adultDrops && def.adultDrops.smallMinPx > def.adultDrops.smallMaxPx) {
      out.push({
        id: def.id,
        path: ['adultDrops', 'smallMinPx'],
        message: 'adultDrops: smallMinPx must not be bigger than smallMaxPx',
      });
    }
    for (const field of ['bloodMinPx', 'mistMinPx'] as const) {
      for (let i = 1; i < levels.length; i++) {
        const lower = levels[i - 1]!;
        const higher = levels[i]!;
        if (def[field][lower] > def[field][higher]) {
          out.push({
            id: def.id,
            path: [field, lower],
            message: `${field}: ${lower} must not be bigger than ${higher}`,
          });
        }
      }
    }
  }
  return out;
}

/**
 * How readable combat feedback is on a small screen (#251): presentation tuning only, never a
 * rule (the sim decides every block, hit and defeat). Sizes are in screen space (CSS px), so a
 * block, a hit and a downed body read at 844×390 from the default follow camera as well as on a
 * desktop monitor. Which effects a moment shows still comes from the gore policy or profile
 * (`resolveGoreTreatment`); these values only size and light what it allows.
 */
const CombatFeedbackType = defineContentType(
  'combat-feedback',
  z.object({
    /** The smallest on-screen width of a spark off a block or a parry. */
    sparkMinPx: ScreenPx,
    /** A short light flash where a blow meets a block or a parry, sized on the screen. */
    blockFlash: Flash,
    /**
     * A small pale flash at the wound of a blow that lands (2-3 frames): "I hit" reads on any
     * background, for every age band, without more blood. Smaller and paler than the block flash.
     */
    hitFlash: Flash,
    /**
     * The same for a blow the local player takes (#310). Smaller and of another colour: both can land
     * in one picture, and which of the two was theirs has to show. Left out: `hitFlash`.
     */
    hurtFlash: Flash.optional(),
    /** The smallest on-screen width of a blood droplet in the air, by blood level. */
    bloodMinPx: BloodMinPx,
    /** The smallest on-screen width of the mist puff at a wound, by blood level. */
    mistMinPx: BloodMinPx,
    /**
     * Adult blood's drops (LIGHT and FULL blood, #251): a spray of mixed drops rather than
     * confetti. Each drop gets its own floor: most a fine `smallMinPx`..`smallMaxPx`, a
     * `largeShare` of them the level's `bloodMinPx`. A `streakShare` are streaks at least
     * `streakAspect` times as long as they are wide at launch, and each drop's colour is
     * `shadeMin`..1 of the blood's, so overlapping drops don't merge into one patch.
     * `perDroplet` drops are thrown for each droplet the gore treatment asks for.
     */
    adultDrops: z.object({
      perDroplet: z.number().int().min(1).max(4),
      smallMinPx: ScreenPx,
      smallMaxPx: ScreenPx,
      largeShare: z.number().min(0).max(1),
      streakShare: z.number().min(0).max(1),
      streakAspect: z.number().min(1).max(8),
      shadeMin: z.number().min(0.2).max(1),
    }),
    /**
     * A faded (downed) body's rim: a fresnel term that keeps the silhouette readable at the fade's
     * floor. `strength` is how bright it glows, `power` how tight to the edge it stays, and
     * `opacity` how much of the way to solid it lifts the edge.
     */
    fadeRim: z.object({
      color: HexColor,
      strength: z.number().min(0).max(4),
      power: z.number().min(0.5).max(8),
      opacity: z.number().min(0).max(1),
    }),
    /**
     * The least a block is felt by a local player in it (the blocker or the attacker), however
     * little of the blow gets through: a camera nudge (0..1 of the shake) and a hit-pause (ms).
     * The player's impact-effects setting and reduced motion still scale or remove both.
     */
    blockNudge: z.object({
      shake: z.number().min(0).max(1),
      hitStopMs: z.number().int().min(0).max(200),
    }),
    /** Sounds of a fight (#310, sound ids): a weapon cutting the air, and a blow landing. */
    sounds: z
      .object({
        swing: ref('sound'),
        /** Where nobody said what struck (a hurt without an attack). */
        blow: ref('sound'),
        /** What strikes on what is struck, by how hard (#487). Every pair once. */
        blows: z.array(BlowSounds).default([]),
        /** What someone without a weapon strikes with, by what they are. */
        unarmed: z
          .object({ PLAYER: Strikes, CHIHUAHUA: Strikes, ENEMY: Strikes })
          .default({ PLAYER: 'FIST', CHIHUAHUA: 'TEETH', ENEMY: 'CLAWS' }),
        /** The weapons a blow is caught on (`GUARD`); with any other the arms catch it (`ARMS`). */
        guards: z.array(Strikes).default([]),
        /** A body struck down comes to lie. */
        fall: ref('sound').optional(),
        /** Music and ambience give way to a blow: down to this share of their level, and back. */
        duck: z
          .object({ to: z.number().min(0).max(1), seconds: z.number().positive().max(3) })
          .optional(),
      })
      .optional(),
  }),
  { check: (defs) => [...checkCombatFeedback(defs), ...checkBlowSounds(defs)] },
);
export default CombatFeedbackType;
export type CombatFeedbackDef = ContentOf<typeof CombatFeedbackType>;

/** The game's combat-feedback definition. */
export function combatFeedbackFor(content: {
  all(type: typeof CombatFeedbackType): CombatFeedbackDef[];
}): CombatFeedbackDef {
  const found = content.all(CombatFeedbackType)[0];
  if (!found) throw new Error('No combat-feedback definition');
  return found;
}
