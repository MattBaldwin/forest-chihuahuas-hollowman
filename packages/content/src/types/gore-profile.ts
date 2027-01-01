import { HIT_LOCATIONS } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { HexColor } from '../schema/appearance';
import { BODIES } from '../schema/blows';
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

/** Exactly one profile is the fallback, for a creature that names none. */
export function checkGoreFallback(
  defs: readonly { id: string; fallback: boolean }[],
): RuleViolation[] {
  if (defs.length === 0) return [];
  const fallbacks = defs.filter((d) => d.fallback);
  if (fallbacks.length === 1) return [];
  const blamed = fallbacks.length === 0 ? defs.slice(0, 1) : fallbacks.slice(1);
  return blamed.map((def) => ({
    id: def.id,
    path: ['fallback'],
    message: 'exactly one gore profile must be the fallback',
  }));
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
    /** What it is made of, for how a blow on it sounds (#487). */
    body: z.enum(BODIES).default('FLESH'),
    /** Colour of blood, spatter and pools (dark red for flesh, amber sap for bark). */
    bloodColor: HexColor,
    /**
     * Colour of blood in the air (spray and mist) at LIGHT and FULL blood (#251), where it has to
     * read on a phone: the palette's blood. Ground marks and pools keep `bloodColor`, drying
     * darker. MINIMAL blood (a teen player's, or `Reduce gore`) keeps `bloodColor` everywhere.
     * Absent: `bloodColor`.
     */
    sprayColor: HexColor.optional(),
    /**
     * Share of a wound's droplets (0..1) thrown back out of the entry, toward the attacker's side
     * and up and out, so some blood leaves on the side the attacker's camera sees (#251). The rest
     * keep the exit direction. LIGHT and FULL blood only; MINIMAL never splashes back.
     */
    entrySplash: z.number().min(0).max(1).default(0),
    /** Colour of what shows at a wound and on severed parts. */
    woundColor: HexColor,
    allowDismemberment: z.boolean(),
    sever: z.array(SeverRule).default([]),
    deathTreatment: DeathTreatment,
    downedTreatment: DeathTreatment,
    /**
     * The profile for a creature that names none (every enemy, until enemies carry
     * `goreProfile`, #44). Exactly one profile is the fallback.
     */
    fallback: z.boolean().default(false),
  }),
  { check: (defs) => [...checkGoreProfiles(defs), ...checkGoreFallback(defs)] },
);
export default GoreProfileType;
export type GoreProfileDef = ContentOf<typeof GoreProfileType>;

/**
 * The gore profile `id` names, or the fallback profile when `id` is absent or unknown: a creature
 * always has rules to follow.
 */
export function goreProfileFor(
  content: { all(type: typeof GoreProfileType): GoreProfileDef[] },
  id?: string,
): GoreProfileDef {
  const all = content.all(GoreProfileType);
  const found =
    (id !== undefined ? all.find((p) => p.id === id) : undefined) ?? all.find((p) => p.fallback);
  if (!found) throw new Error('No fallback gore profile');
  return found;
}
