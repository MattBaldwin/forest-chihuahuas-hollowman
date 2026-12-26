/**
 * Melee hit detection and resolution (#39, ADR 0031). Pure functions; the `combat-hits` system
 * feeds them the ECS state.
 *
 * Detection is a swept shape cast in the sim: on each active tick, the strike (a capsule from the
 * attacker's shoulder out to its reach, as thick as the striking part) sweeps its share of the
 * attack's arc, and is tested at a few angles across that share against each target's hitbox (a
 * vertical capsule from its feet). The static world blocks strikes (`castStaticRay`), so nobody is
 * hit through a wall.
 */
import type { DamageType, HitLocation } from '@fch/protocol';
import { forwardFromYaw } from '../movement';
import {
  isInvulnerable,
  isParrying,
  msToTicks,
  type CombatMotion,
  type ResolvedAttack,
} from './combat';
import type { CombatConfig } from './config';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A vertical capsule standing on (x, y, z). */
export interface Hitbox {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
}

/** The strike sweeps at most this much between two tested angles. */
const SWEEP_STEP = (15 * Math.PI) / 180;

/** Closest points of segments p1–q1 and p2–q2: parameters s, t in [0, 1] and squared distance. */
export function closestSegmentPoints(
  p1: Vec3,
  q1: Vec3,
  p2: Vec3,
  q2: Vec3,
): { s: number; t: number; dist2: number } {
  const d1 = { x: q1.x - p1.x, y: q1.y - p1.y, z: q1.z - p1.z };
  const d2 = { x: q2.x - p2.x, y: q2.y - p2.y, z: q2.z - p2.z };
  const r = { x: p1.x - p2.x, y: p1.y - p2.y, z: p1.z - p2.z };
  const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  let s: number;
  let t: number;
  const EPS = 1e-12;
  if (a <= EPS && e <= EPS) {
    s = 0;
    t = 0;
  } else if (a <= EPS) {
    s = 0;
    t = clamp01(f / e);
  } else {
    const c = dot(d1, r);
    if (e <= EPS) {
      t = 0;
      s = clamp01(-c / a);
    } else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      s = denom > EPS ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  const cx = p1.x + d1.x * s - (p2.x + d2.x * t);
  const cy = p1.y + d1.y * s - (p2.y + d2.y * t);
  const cz = p1.z + d1.z * s - (p2.z + d2.z * t);
  return { s, t, dist2: cx * cx + cy * cy + cz * cz };
}

/** Where on the target a strike touched, from the height of the touch above its feet. */
export function hitLocationAt(heightFraction: number, config: CombatConfig): HitLocation {
  if (heightFraction >= config.headFraction) return 'HEAD';
  if (heightFraction >= config.legsFraction) return 'TORSO';
  return 'LEGS';
}

export interface StrikeContact {
  location: HitLocation;
  /** The point on the strike nearest the target, and its distance from the strike's origin. */
  point: Vec3;
  distance: number;
}

/**
 * The height a strike at `target` is swung at (#330). It starts at the attacker's shoulder. While a
 * swing there can touch the target's body at all (the vertical gap is within the strike's and the
 * body's radii), it stays there: every strike that could land before lands exactly as before.
 * Otherwise it goes to the nearest part of the body, as far as the attacker can take it: down to
 * its own feet (it stoops or bends), up to its shoulder plus its reach (an arm raised). So a tall
 * attacker reaches a player or a dog, a player reaches a dog, and a small attacker cannot strike
 * above its reach.
 */
export function strikeHeight(
  attacker: { feetY: number; shoulderY: number; reach: number; hitRadius: number },
  target: Hitbox,
): number {
  const r = Math.min(target.radius, target.height / 2);
  const shoulder = attacker.shoulderY;
  const nearest = Math.min(target.y + target.height - r, Math.max(target.y + r, shoulder));
  if (Math.abs(nearest - shoulder) <= attacker.hitRadius + r) return shoulder;
  return Math.min(shoulder + attacker.reach, Math.max(attacker.feetY, nearest));
}

/**
 * Test one active tick of an attack against one target. `activeIndex` is which active tick this is
 * (0-based). Returns where it touched, or null. `origin` is the attacker's shoulder.
 */
export function sweepStrike(
  origin: Vec3,
  attack: ResolvedAttack,
  attackYaw: number,
  activeIndex: number,
  target: Hitbox,
  config: CombatConfig,
): StrikeContact | null {
  const f0 = activeIndex / attack.active;
  const f1 = (activeIndex + 1) / attack.active;
  const share = attack.arc * (f1 - f0);
  const steps = Math.max(1, Math.ceil(share / SWEEP_STEP));
  const r = Math.min(target.radius, target.height / 2);
  const bottom = { x: target.x, y: target.y + r, z: target.z };
  const top = { x: target.x, y: target.y + target.height - r, z: target.z };
  const reachSum = attack.hitRadius + r;
  let best: { dist2: number; s: number; tip: Vec3 } | null = null;
  for (let k = 0; k <= steps; k++) {
    const f = f0 + ((f1 - f0) * k) / steps;
    // Sweep from the attacker's left (+yaw) to its right, or back.
    const yaw = attackYaw + (attack.sweep ?? 1) * (attack.arc / 2 - attack.arc * f);
    const fwd = forwardFromYaw(yaw);
    const tip = {
      x: origin.x + fwd.x * attack.reach,
      y: origin.y,
      z: origin.z + fwd.z * attack.reach,
    };
    const hit = closestSegmentPoints(origin, tip, bottom, top);
    if (hit.dist2 <= reachSum * reachSum && (!best || hit.dist2 < best.dist2)) {
      best = { dist2: hit.dist2, s: hit.s, tip };
    }
  }
  if (!best) return null;
  const point = {
    x: origin.x + (best.tip.x - origin.x) * best.s,
    y: origin.y + (best.tip.y - origin.y) * best.s,
    z: origin.z + (best.tip.z - origin.z) * best.s,
  };
  // The height the strike met the target at, within the target's extent.
  const touchY = Math.min(target.y + target.height, Math.max(target.y, point.y));
  return {
    location: hitLocationAt((touchY - target.y) / target.height, config),
    point,
    distance: attack.reach * best.s,
  };
}

/** What a defender brings to a hit. */
export interface Defender {
  combat: CombatMotion;
  /** Facing (radians) and position, for the block arc. */
  yaw: number;
  x: number;
  z: number;
  stamina: number;
  /** Flat reduction of physical damage (the ARMOR stat, floored at 0). */
  armor: number;
  /** Fraction of each damage type ignored (1 = immune, negative = weak). */
  resist: Readonly<Record<DamageType, number>>;
  /** Weak to area attacks (#49): a swing at least `minArc` radians wide does `multiplier`×. */
  area?: { minArc: number; multiplier: number };
}

export type HitOutcome =
  | { kind: 'EVADED' }
  | { kind: 'PARRIED'; attackerStagger: number }
  | {
      kind: 'DAMAGED';
      amount: number;
      blocked: boolean;
      /** Stamina the block cost the defender. */
      staminaCost: number;
      /** Ticks the defender cannot act (0: none). */
      stagger: number;
      guardBroken: boolean;
    };

/** Whether an attacker at (ax, az) is inside the defender's block arc. */
export function inBlockArc(d: Defender, ax: number, az: number, config: CombatConfig): boolean {
  const dx = ax - d.x;
  const dz = az - d.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return true;
  const fwd = forwardFromYaw(d.yaw);
  const cos = (fwd.x * dx + fwd.z * dz) / len;
  return cos >= Math.cos(((config.blockArcDegrees / 2) * Math.PI) / 180);
}

/** Damage after the defender's resistances and armour (armour stops physical damage only). */
export function mitigate(
  raw: number,
  type: DamageType,
  armor: number,
  resist: Readonly<Record<DamageType, number>>,
  config: CombatConfig,
): number {
  const factor = Math.max(0, 1 - (resist[type] ?? 0));
  const after = raw * factor;
  if (type !== 'PHYSICAL') return after;
  return Math.max(after - Math.max(0, armor), after * config.minArmorFraction);
}

/**
 * Resolve a strike that touched a defender, in this order: dodge invulnerability, parry, block
 * (with guard break when the stamina runs out), then a clean hit.
 */
export function resolveHit(
  d: Defender,
  attackerX: number,
  attackerZ: number,
  attack: ResolvedAttack,
  config: CombatConfig,
): HitOutcome {
  if (isInvulnerable(d.combat, config)) return { kind: 'EVADED' };
  // A sweep wide enough to catch several at once breaks what is weak to it (#49).
  if (d.area && attack.arc >= d.area.minArc - 1e-9) {
    attack = { ...attack, damage: attack.damage * d.area.multiplier };
  }
  const facing = d.combat.action === 'BLOCK' && inBlockArc(d, attackerX, attackerZ, config);
  if (facing && isParrying(d.combat, config)) {
    return { kind: 'PARRIED', attackerStagger: msToTicks(config.parryStaggerMs) };
  }
  if (facing) {
    const cost = attack.damage * config.blockStaminaPerDamage;
    if (d.stamina >= cost) {
      const through = attack.damage * (1 - config.blockDamageReduction);
      return {
        kind: 'DAMAGED',
        amount: mitigate(through, attack.damageType, d.armor, d.resist, config),
        blocked: true,
        staminaCost: cost,
        stagger: 0,
        guardBroken: false,
      };
    }
    // Guard broken: the block gives way, the full blow lands and the defender reels.
    return {
      kind: 'DAMAGED',
      amount: mitigate(attack.damage, attack.damageType, d.armor, d.resist, config),
      blocked: false,
      staminaCost: d.stamina,
      stagger: Math.max(attack.hitStagger, msToTicks(config.guardBreakStaggerMs)),
      guardBroken: true,
    };
  }
  return {
    kind: 'DAMAGED',
    amount: mitigate(attack.damage, attack.damageType, d.armor, d.resist, config),
    blocked: false,
    staminaCost: 0,
    stagger: attack.hitStagger,
    guardBroken: false,
  };
}
