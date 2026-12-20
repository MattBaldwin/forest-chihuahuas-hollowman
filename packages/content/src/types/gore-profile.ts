import { HIT_LOCATIONS } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { HexColor } from '../schema/appearance';
import { BloodLevel, DeathTreatment } from './gore-policy';

/** Body parts a gore profile can sever. A rig maps each to a bone (presentation, #40). */
export const SEVERABLE_PARTS = ['HEAD', 'ARM', 'LEG'] as const;
export const SeverablePart = z.enum(SEVERABLE_PARTS);
export type SeverablePart = z.infer<typeof SeverablePart>;

const HitLocation = z.enum(HIT_LOCATIONS);

/**
 * One way a blow can take a part off. A hit at `location` severs `part` when it deals at least
 * `minDamageFraction` of the target's maximum health, and only when it is the killing blow if
 * `lethalOnly`. The first matching rule wins; a part is severed once.
 */
export const SeverRule = z.object({
  location: HitLocation,
  part: SeverablePart,
  minDamageFraction: z.number().min(0).max(1).default(0),
  lethalOnly: z.boolean().default(true),
});
export type SeverRule = z.infer<typeof SeverRule>;

type GoreProfileFields = {
  id: string;
  allowDismemberment: boolean;
  sever: readonly SeverRule[];
};

/** A profile that severs must allow dismemberment, and one that allows it should say how. */
export function checkGoreProfiles(defs: readonly GoreProfileFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const def of defs) {
    if (!def.allowDismemberment && def.sever.length > 0) {
      out.push({ id: def.id, path: ['sever'], message: 'sever rules need allowDismemberment' });
    }
    if (def.allowDismemberment && def.sever.length === 0) {
      out.push({ id: def.id, path: ['sever'], message: 'allowDismemberment needs sever rules' });
    }
  }
  return out;
}

/**
 * How violence is shown on a creature (#40, art direction → Gore rules): an enemy's blood, what
 * can be severed, and how it goes down and dies. Enemies point at one (`enemy.goreProfile`, #44);
 * presentation follows it through `resolveGoreTreatment`, and never branches on the enemy.
 *
 * The fields shared with `gore-policy` (`bloodLevel`, `allowDismemberment`, `deathTreatment`,
 * `downedTreatment`) mean the same thing, so one decision function serves players and creatures.
 */
const GoreProfileType = defineContentType(
  'gore-profile',
  z.object({
    bloodLevel: BloodLevel,
    /** Colour of blood, spatter and pools (dark red for flesh, amber sap for bark). */
    bloodColor: HexColor,
    /** Colour of what shows at a wound and on severed parts. */
    woundColor: HexColor,
    allowDismemberment: z.boolean(),
    sever: z.array(SeverRule).default([]),
    deathTreatment: DeathTreatment,
    downedTreatment: DeathTreatment,
  }),
  { check: checkGoreProfiles },
);
export default GoreProfileType;
export type GoreProfileDef = ContentOf<typeof GoreProfileType>;
