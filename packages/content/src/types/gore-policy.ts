import { AGE_BANDS } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { AgeBand } from '../schema/appearance';

/** How much blood is shown, least to most. */
export const BLOOD_LEVELS = ['NONE', 'MINIMAL', 'LIGHT', 'FULL'] as const;
export const BloodLevel = z.enum(BLOOD_LEVELS);
export type BloodLevel = z.infer<typeof BloodLevel>;

/** How a downed or dead character is shown. */
export const DEATH_TREATMENTS = ['GRAPHIC', 'CUT_AWAY', 'FADE'] as const;
export const DeathTreatment = z.enum(DEATH_TREATMENTS);
export type DeathTreatment = z.infer<typeof DeathTreatment>;

/**
 * Bible Non-Negotiable #8, as data: a `TEEN` character is never shown with graphic gore or
 * dismemberment, and is downed and dies off-screen (cut-away or fade, light spatter at most).
 * Enforced here so a content change can never break it.
 */
export const TEEN_LIMITS = {
  maxBlood: 'LIGHT',
  allowDismemberment: false,
  allowedTreatments: ['CUT_AWAY', 'FADE'],
} as const satisfies {
  maxBlood: BloodLevel;
  allowDismemberment: boolean;
  allowedTreatments: readonly DeathTreatment[];
};

type GorePolicyFields = {
  id: string;
  ageBand: AgeBand;
  bloodLevel: BloodLevel;
  allowDismemberment: boolean;
  deathTreatment: DeathTreatment;
  downedTreatment: DeathTreatment;
};

/** One policy per age band, and the teen policy inside `TEEN_LIMITS`. */
export function checkGorePolicies(defs: readonly GorePolicyFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const band of AGE_BANDS) {
    const matching = defs.filter((d) => d.ageBand === band);
    if (matching.length === 0) out.push({ message: `No gore policy for age band ${band}` });
    if (matching.length > 1) {
      out.push({
        message: `Age band ${band} has ${matching.length} gore policies: ${matching
          .map((d) => d.id)
          .join(', ')}`,
      });
    }
  }
  const allowed: readonly DeathTreatment[] = TEEN_LIMITS.allowedTreatments;
  for (const teen of defs.filter((d) => d.ageBand === 'TEEN')) {
    if (BLOOD_LEVELS.indexOf(teen.bloodLevel) > BLOOD_LEVELS.indexOf(TEEN_LIMITS.maxBlood)) {
      out.push({ id: teen.id, path: ['bloodLevel'], message: 'TEEN blood is LIGHT at most' });
    }
    if (teen.allowDismemberment !== TEEN_LIMITS.allowDismemberment) {
      out.push({ id: teen.id, path: ['allowDismemberment'], message: 'TEEN: never dismember' });
    }
    for (const field of ['deathTreatment', 'downedTreatment'] as const) {
      if (!allowed.includes(teen[field])) {
        out.push({ id: teen.id, path: [field], message: 'TEEN: cut away or fade, never graphic' });
      }
    }
  }
  return out;
}

/**
 * How violence is shown on a player character of one age band (art direction → Gore rules).
 * Presentation code looks the policy up by the character's age band and follows it; it never
 * branches on the age band itself.
 */
const GorePolicyType = defineContentType(
  'gore-policy',
  z.object({
    ageBand: AgeBand,
    bloodLevel: BloodLevel,
    allowDismemberment: z.boolean(),
    /** How death is shown. */
    deathTreatment: DeathTreatment,
    /** How going down (bleeding out, awaiting revive) is shown. */
    downedTreatment: DeathTreatment,
  }),
  { check: checkGorePolicies },
);
export default GorePolicyType;
export type GorePolicyDef = ContentOf<typeof GorePolicyType>;
