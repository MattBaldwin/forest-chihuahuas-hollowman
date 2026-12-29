/**
 * Turning a wielder's stats and weapon content into a concrete attack (#39). Data-driven: the
 * moveset comes from the main-hand item's content (or the configured unarmed moveset), the numbers
 * from the wielder's aggregated stats. No branch looks at an item id.
 */
import {
  ItemType,
  MovesetType,
  type ContentRegistry,
  type ItemStat,
  type MovesetDef,
  movesetMove,
} from '@fch/content';
import type { AttackKind } from '@fch/protocol';
import type { CharacterStats } from '../equipment/stats';
import { msToTicks, type ResolvedAttack } from './combat';
import { ATTACK_SPEED_FACTOR_LIMITS, STAT_LIMITS } from './config';

const clamp = (v: number, min: number, max: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;

/**
 * A wearer's stats as combat and movement use them: each limited stat kept inside `STAT_LIMITS`,
 * so a content modifier of 0 or below never yields zero speed, a negative stamina pool or armour
 * that heals (#35 review).
 */
export function effectiveStats(stats: Readonly<CharacterStats>): CharacterStats {
  const out = { ...stats };
  for (const [stat, limit] of Object.entries(STAT_LIMITS) as [
    ItemStat,
    { min: number; max: number },
  ][]) {
    out[stat] = clamp(out[stat], limit.min, limit.max);
  }
  return out;
}

/** What `resolveAttack` needs to know about the weapon in hand. */
export interface Weapon {
  readonly moveset: MovesetDef;
  /** The weapon's own ATTACK_SPEED (its timings are authored at this speed). */
  readonly attackSpeed: number;
}

/**
 * The attack a wielder makes with `weapon`: timings scaled by how much faster or slower the
 * wielder's ATTACK_SPEED is than the weapon's own, damage and reach from the wielder's stats.
 * `step` picks the swing of a light chain (0: the first).
 */
export function resolveAttack(
  kind: AttackKind,
  weapon: Weapon,
  stats: Readonly<CharacterStats>,
  step = 0,
): ResolvedAttack {
  const { chain } = weapon.moveset;
  // A weapon swapped mid-chain may have fewer swings: start it over.
  const at = kind === 'LIGHT' && step <= chain.length ? step : 0;
  const move = movesetMove(weapon.moveset, kind, at);
  const s = effectiveStats(stats);
  const ratio = s.ATTACK_SPEED / Math.max(STAT_LIMITS.ATTACK_SPEED.min, weapon.attackSpeed);
  const speed = clamp(ratio, ATTACK_SPEED_FACTOR_LIMITS.min, ATTACK_SPEED_FACTOR_LIMITS.max);
  return {
    kind,
    move: `${weapon.moveset.id}:${kind}`,
    windup: msToTicks(move.windupMs / speed),
    active: Math.max(1, msToTicks(move.activeMs / speed)),
    recovery: msToTicks(move.recoveryMs / speed),
    damage: s.DAMAGE * move.damageMultiplier,
    damageType: weapon.moveset.damageType,
    reach: Math.max(0, s.REACH - move.reachLess),
    hitRadius: weapon.moveset.hitRadius,
    arc: (move.arcDegrees * Math.PI) / 180,
    staminaCost: move.staminaCost,
    hitStagger: msToTicks(move.hitStaggerMs),
    ...(move.turnMaxDegrees === undefined
      ? {}
      : { turnMax: (move.turnMaxDegrees * Math.PI) / 180 }),
    ...(move.lungeTo === undefined ? {} : { lungeTo: move.lungeTo }),
    ...(move.lungeMax ? { lungeMax: move.lungeMax, leadMax: msToTicks(move.leadMaxMs) } : {}),
    ...(move.knockback ? { knockback: move.knockback } : {}),
    ...(move.stepIn ? { stepIn: move.stepIn } : {}),
    ...(move.stepAlone ? { stepAlone: Math.min(move.stepAlone, move.stepIn) } : {}),
    sweep: move.sweep === 'RIGHT_TO_LEFT' ? -1 : 1,
    ...(move.flat ? { flat: true } : {}),
    step: at,
    steps: kind === 'LIGHT' ? chain.length + 1 : 1,
    ...(move.motion === undefined ? {} : { motion: move.motion }),
    ...(move.chainAfterMs === undefined
      ? {}
      : { chainAfter: msToTicks(move.chainAfterMs / speed) }),
    ...(move.dodgeAfterMs === undefined
      ? {}
      : { dodgeAfter: msToTicks(move.dodgeAfterMs / speed) }),
    ...(move.blockAfterMs === undefined
      ? {}
      : { blockAfter: msToTicks(move.blockAfterMs / speed) }),
    ...(move.moveAfterMs === undefined ? {} : { moveAfter: msToTicks(move.moveAfterMs / speed) }),
  };
}

/** Weapons by what is in the hand, cached (content is read-only for a sim's life). */
export interface WeaponLookup {
  /** The weapon a main-hand item makes (`undefined`: empty hand). */
  forItem(itemId: string | undefined): Weapon;
  /** A moveset wielded at `attackSpeed` (combatants without equipment). */
  forMoveset(movesetId: string, attackSpeed: number): Weapon;
}

/**
 * Throws if the unarmed moveset is missing from content, so a misconfigured sim fails at creation,
 * not at the first punch. Items without a moveset, or whose definition is gone, fight unarmed with
 * their own stats.
 */
export function createWeaponLookup(
  content: ContentRegistry,
  unarmedMoveset: string,
  baseAttackSpeed: number,
  /** What an empty hand strikes with, if it is not the `unarmedMoveset` (#310). */
  bareHandsMoveset = unarmedMoveset,
): WeaponLookup {
  const unarmed = content.require(MovesetType, unarmedMoveset);
  const fists = content.require(MovesetType, bareHandsMoveset);
  const empty: Weapon = { moveset: fists, attackSpeed: baseAttackSpeed };
  const items = new Map<string, Weapon>();
  return {
    forItem(itemId) {
      if (itemId === undefined) return empty;
      let weapon = items.get(itemId);
      if (!weapon) {
        const item = content.get(ItemType, itemId);
        const moveset =
          item?.moveset === undefined ? undefined : content.get(MovesetType, item.moveset);
        weapon = {
          moveset: moveset ?? unarmed,
          attackSpeed: item?.stats.ATTACK_SPEED ?? baseAttackSpeed,
        };
        items.set(itemId, weapon);
      }
      return weapon;
    },
    forMoveset(movesetId, attackSpeed) {
      return { moveset: content.get(MovesetType, movesetId) ?? unarmed, attackSpeed };
    },
  };
}
