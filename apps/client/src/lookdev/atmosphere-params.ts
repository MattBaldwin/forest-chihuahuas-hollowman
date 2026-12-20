import { ZoneType } from '@fch/content';
import { gameContent } from '../content';
import { cloneLook, DEFAULT_LOOK, type LookSettings } from '../engine/look/look-settings';
import {
  resolveLook,
  SKY_PHASE_LOOKS,
  SKY_PHASES,
  type SkyPhase,
  ZoneAir,
} from '../engine/look/zone-atmosphere';

/**
 * Look-dev URL params for the atmosphere (#27): `?zone=drowned-hollow` (or `zone.drowned-hollow`)
 * dresses the camp in that ring's fog, cloud and moonlight; `?phase=day|dusk|night|dawn` sets the
 * time of night. Without either, the signed-off #108 look is returned unchanged.
 */
export function lookdevLook(search: string, base: LookSettings = DEFAULT_LOOK): LookSettings {
  const params = new URLSearchParams(search);
  const zoneParam = params.get('zone');
  const phaseParam = params.get('phase')?.toUpperCase();
  if (!zoneParam && !phaseParam) return cloneLook(base);
  const zones = gameContent().all(ZoneType);
  const id = zoneParam?.startsWith('zone.') ? zoneParam : `zone.${zoneParam ?? ''}`;
  const zone = zones.find((z) => z.id === id) ?? [...zones].sort((a, b) => a.ring - b.ring)[0]!;
  const phase: SkyPhase = (SKY_PHASES as readonly string[]).includes(phaseParam ?? '')
    ? (phaseParam as SkyPhase)
    : 'NIGHT';
  const air = new ZoneAir([{ outerRadius: 1, atmosphere: zone.atmosphere }]).at(0);
  return resolveLook(base, air, SKY_PHASE_LOOKS[phase], cloneLook(base));
}

/**
 * `?camera=x,y,z,tx,ty,tz`: a free camera at (x, y, z) looking at (tx, ty, tz), for screenshots
 * that need a framing the named shots lack (the dusk and dawn horizons).
 */
export function freeCameraFromSearch(
  search: string,
): { position: [number, number, number]; target: [number, number, number] } | null {
  const raw = new URLSearchParams(search).get('camera');
  const v = raw?.split(',').map(Number);
  if (!v || v.length !== 6 || v.some((n) => !Number.isFinite(n))) return null;
  return { position: [v[0]!, v[1]!, v[2]!], target: [v[3]!, v[4]!, v[5]!] };
}
