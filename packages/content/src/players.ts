import type { AgeBand } from '@fch/protocol';
import type { ContentRegistry } from './registry';
import AppearancePresetType, { type AppearancePresetDef } from './types/appearance-preset';
import GorePolicyType, { type GorePolicyDef } from './types/gore-policy';

/**
 * The gore policy for a character's age band. Presentation code (blood, dismemberment, downed
 * and death treatment) asks this and follows the answer, so no renderer branches on age.
 * Validation guarantees exactly one policy per band.
 */
export function gorePolicyFor(content: ContentRegistry, ageBand: AgeBand): GorePolicyDef {
  const policy = content.all(GorePolicyType).find((p) => p.ageBand === ageBand);
  if (!policy) throw new Error(`No gore policy for age band ${ageBand}`);
  return policy;
}

/** Every appearance preset, in ID order. */
export function appearancePresets(content: ContentRegistry): AppearancePresetDef[] {
  return content.all(AppearancePresetType);
}
