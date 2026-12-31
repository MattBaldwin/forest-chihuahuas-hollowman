/**
 * How a combat moment is shown (#40): the one place presentation decides blood, severing and the
 * downed and death treatment. Pure and table-tested.
 *
 * Bible Non-Negotiable #8: a `TEEN` player character is never shown with graphic gore. That rule
 * is data: the teen `gore-policy` (validated by `checkGorePolicies`) allows minimal blood, no
 * dismemberment and a cut-away or fade. This function only ever follows the rules it is given and
 * never sees an age band, so render code cannot branch on age. Creatures pass their
 * `gore-profile`, which has the same fields.
 */
import type { DamageType, HitLocation } from '@fch/protocol';
import type { BloodLevel, DeathTreatment, SeverablePart, SeverRule } from '@fch/content';

/** What both a `gore-policy` (players, by age band) and a `gore-profile` (creatures) say. */
export interface GoreRules {
  readonly bloodLevel: BloodLevel;
  readonly allowDismemberment: boolean;
  readonly deathTreatment: DeathTreatment;
  readonly downedTreatment: DeathTreatment;
  /** How parts come off (profiles only; a policy that allows dismemberment has no rules yet). */
  readonly sever?: readonly SeverRule[];
}

/** The player's comfort settings that bear on gore. */
export interface GoreSettings {
  /** `Reduce gore` (art direction): minimal blood, never dismember, fade, for every entity. */
  readonly reduceGore: boolean;
}

/** The moments presentation shows, read from the authority's combat events. */
export type GoreEvent =
  | {
      readonly kind: 'HIT';
      /** Damage that got through (after block and resistances). */
      readonly damage: number;
      readonly healthMax: number;
      readonly hitLocation: HitLocation;
      readonly damageType: DamageType;
      readonly blocked: boolean;
      /** This hit took the target to zero health. */
      readonly lethal: boolean;
      /** What struck can take a part off (a moveset's `severs`). Absent: it can. */
      readonly severs?: boolean;
    }
  /** Health reached zero and the fighter went down (`ENTITY_DEFEATED`; downed rules are #42's). */
  | { readonly kind: 'DOWNED' }
  /** Dead for good (#42). */
  | { readonly kind: 'DEATH' };

/** How a body is shown going down or dying. `NONE`: not a downed or death moment. */
export type BodyTreatment = 'NONE' | 'COLLAPSE' | 'CUT_AWAY' | 'FADE';

export interface GoreTreatment {
  /** The blood level actually shown for this moment (never above the rules' level). */
  readonly blood: BloodLevel;
  /** Blood droplets to spray from the wound. */
  readonly spray: number;
  /** Radius (m) of a blood splat decal on the ground under the hit; 0 for none. */
  readonly splat: number;
  /** Radius (m) of a blood pool spreading under the body; 0 for none. */
  readonly pool: number;
  /** A part to sever, or null. Only ever set when the rules allow dismemberment. */
  readonly sever: SeverablePart | null;
  /** Sparks off a blocked blow. */
  readonly sparks: number;
  /** Embers off a fire or light hit (they burn rather than bleed). */
  readonly embers: number;
  readonly body: BodyTreatment;
}

const NONE: GoreTreatment = {
  blood: 'NONE',
  spray: 0,
  splat: 0,
  pool: 0,
  sever: null,
  sparks: 0,
  embers: 0,
  body: 'NONE',
};

const ORDER: readonly BloodLevel[] = ['NONE', 'MINIMAL', 'LIGHT', 'FULL'];

/** The lower of two blood levels. */
export function minBlood(a: BloodLevel, b: BloodLevel): BloodLevel {
  return ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b;
}

/** `Reduce gore` caps blood here, for every entity. */
export const REDUCED_GORE_BLOOD: BloodLevel = 'MINIMAL';

/** Droplets per blood level at full severity (agent's choice). MINIMAL is a light spatter. */
const SPRAY: Readonly<Record<BloodLevel, number>> = { NONE: 0, MINIMAL: 4, LIGHT: 8, FULL: 16 };
/** Ground splat radius (m) per level; MINIMAL leaves none. */
const SPLAT: Readonly<Record<BloodLevel, number>> = { NONE: 0, MINIMAL: 0, LIGHT: 0.25, FULL: 0.5 };
/** A blow that takes nothing off, a fist's or a claw's, leaves drops of this share, no puddles (#310). */
const UNCUT = 0.45;
/** Pool radius (m) under a body shown graphically. */
const POOL: Readonly<Record<BloodLevel, number>> = { NONE: 0, MINIMAL: 0, LIGHT: 0.4, FULL: 0.95 };
/** The most sparks off a block, and embers off a fire or light hit. */
const MAX_SPARKS = 24;
const MAX_EMBERS = 16;
/** A block always reads, however little of the blow gets through. */
const MIN_SPARKS = 10;

/** How hard a hit reads, 0..1: a fifth of the target's health or more is the full effect. */
export function hitSeverity(damage: number, healthMax: number): number {
  if (!(damage > 0) || !(healthMax > 0)) return 0;
  return Math.min(1, (damage / healthMax) * 5);
}

function bodyFor(treatment: DeathTreatment): BodyTreatment {
  return treatment === 'GRAPHIC' ? 'COLLAPSE' : treatment;
}

function severFor(rules: GoreRules, e: Extract<GoreEvent, { kind: 'HIT' }>): SeverablePart | null {
  if (!rules.allowDismemberment || e.blocked || e.damageType !== 'PHYSICAL') return null;
  if (e.severs === false) return null;
  const fraction = e.healthMax > 0 ? e.damage / e.healthMax : 0;
  for (const rule of rules.sever ?? []) {
    if (rule.location !== e.hitLocation) continue;
    if (rule.lethalOnly && !e.lethal) continue;
    if (fraction < rule.minDamageFraction) continue;
    return rule.part;
  }
  return null;
}

/**
 * Decide how one combat moment is shown for one entity, from its gore rules (policy or profile)
 * and the player's settings. Every gore effect in the game asks this first.
 */
export function resolveGoreTreatment(
  policy: GoreRules,
  settings: GoreSettings,
  event: GoreEvent,
): GoreTreatment {
  // Reduce gore wins over everything: minimal blood, never dismember, fade.
  const rules: GoreRules = settings.reduceGore
    ? {
        bloodLevel: minBlood(policy.bloodLevel, REDUCED_GORE_BLOOD),
        allowDismemberment: false,
        deathTreatment: 'FADE',
        downedTreatment: 'FADE',
      }
    : policy;
  if (event.kind === 'DOWNED' || event.kind === 'DEATH') {
    const t = event.kind === 'DOWNED' ? rules.downedTreatment : rules.deathTreatment;
    const graphic = t === 'GRAPHIC';
    // Off-screen treatments show no blood at all; a light spatter belongs to the hit.
    const blood = graphic ? rules.bloodLevel : 'NONE';
    return { ...NONE, blood, pool: POOL[blood], body: bodyFor(t) };
  }

  const severity = hitSeverity(event.damage, event.healthMax);
  // A block always reads, even one that absorbs the whole blow (#251).
  if (event.blocked) {
    return { ...NONE, sparks: Math.max(MIN_SPARKS, Math.round(MAX_SPARKS * severity)) };
  }
  if (event.damage <= 0) return NONE;
  if (event.damageType !== 'PHYSICAL') {
    return { ...NONE, embers: Math.max(3, Math.round(MAX_EMBERS * severity)) };
  }
  const blood = rules.bloodLevel;
  const sever = severFor(rules, event);
  // A severing hit always sprays its fullest.
  const k = sever ? 1 : 0.35 + 0.65 * severity;
  return {
    ...NONE,
    blood,
    spray: Math.round(SPRAY[blood] * k * (sever ? 1.5 : 1)),
    splat: SPLAT[blood] * (0.6 + 0.4 * k) * (event.severs === false ? UNCUT : 1),
    sever,
  };
}
