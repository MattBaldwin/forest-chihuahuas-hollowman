/**
 * Combat animation (#40), pure: which clip a fighter's combat action plays over locomotion, and
 * how strongly. The action comes from the authority's snapshot (`EntityState.combat.action`), or
 * from prediction for the local player, so animation always follows the sim and never decides
 * anything.
 */
import type { CombatAction } from '@fch/protocol';
import { damp } from '@fch/shared';

/** Combat clips a rig provides (see `CharacterRig.combatClips`). */
export const COMBAT_CLIPS = [
  'attackLight',
  'attackHeavy',
  'block',
  'dodge',
  'stagger',
  'defeated',
  /** Struck from the front it goes over backwards. */
  'defeatedBack',
  /** A short flinch on a hit that does not stagger, layered at part weight. */
  'flinch',
] as const;
export type CombatClip = (typeof COMBAT_CLIPS)[number];

/** The clip each action plays; `NONE` plays none (locomotion only). */
export function combatClipFor(action: CombatAction): CombatClip | null {
  switch (action) {
    case 'LIGHT_ATTACK':
      return 'attackLight';
    case 'HEAVY_ATTACK':
      return 'attackHeavy';
    case 'BLOCK':
      return 'block';
    case 'DODGE':
      return 'dodge';
    case 'STAGGER':
      return 'stagger';
    case 'DEFEATED':
      return 'defeated';
    case 'NONE':
      return null;
  }
}

/** How fast the combat layer fades in and out (1/s): a punch must read within a tick or two. */
export const COMBAT_BLEND_RATE = 24;
/** A flinch's weight at its peak, and how long it lasts (s). */
export const FLINCH_WEIGHT = 0.55;
export const FLINCH_SECONDS = 0.3;

/**
 * Playback rate that fits a clip into the time the action lasts (an attack's wind-up, active and
 * recovery from `ATTACK_STARTED`), within sane limits; 1 when the length is unknown.
 */
export function fitRate(clipSeconds: number, actionMs: number | undefined): number {
  if (!(actionMs && actionMs > 0) || !(clipSeconds > 0)) return 1;
  return Math.min(3, Math.max(0.5, clipSeconds / (actionMs / 1000)));
}

/** Ease the combat layer's weight towards on (1) or off (0); snaps once it is nearly there. */
export function blendCombatWeight(current: number, on: boolean, dt: number): number {
  const target = on ? 1 : 0;
  const w = damp(current, target, COMBAT_BLEND_RATE, dt);
  return Math.abs(w - target) < 0.002 ? target : w;
}

/** A flinch's weight `t` seconds after the hit: up fast, down over `FLINCH_SECONDS`. */
export function flinchWeight(t: number): number {
  if (t < 0 || t >= FLINCH_SECONDS) return 0;
  const up = Math.min(1, t / 0.05);
  return FLINCH_WEIGHT * up * (1 - t / FLINCH_SECONDS);
}
