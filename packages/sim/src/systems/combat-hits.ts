import { TICK_MS } from '@fch/protocol';
import { query } from 'bitecs';
import { combatPhase, defeat, stagger, type ResolvedAttack } from '../combat/combat';
import { resolveHit, sweepStrike, type Defender } from '../combat/hits';
import { defineSystem, type SimContext } from './types';

/**
 * Lands strikes (#39, ADR 0031). For each fighter on an active tick of an attack, sweeps the
 * strike against every hostile fighter's hitbox, stops it at walls, and resolves what touched:
 * dodge invulnerability, parry (the attacker reels), block (costs the blocker stamina; a guard
 * that runs dry breaks), or a clean hit. Damage, staggers and defeats are decided here, on the
 * authority only (not part of client-side prediction), and announced as events.
 *
 * Fighters are visited in entity-id order, so the outcome of a tick is deterministic.
 */
export const combatHitsSystem = defineSystem({
  name: 'combat-hits',
  stage: 'GAMEPLAY',
  order: 0,
  setup: () => (ctx) => {
    const { Combat, Health, Transform, Hitbox } = ctx.c;
    const fighters = [...query(ctx.world, [Combat, Health, Transform, Hitbox])].sort(
      (a, b) => a - b,
    );
    announceStarts(ctx, fighters);
    for (const attacker of fighters) {
      const c = Combat.state[attacker];
      if (!c || combatPhase(c) !== 'ACTIVE') continue;
      const attack = c.attack as ResolvedAttack;
      const origin = {
        x: Transform.x[attacker] as number,
        y:
          (Transform.y[attacker] as number) +
          (Hitbox.height[attacker] as number) * ctx.config.combat.strikeHeightFraction,
        z: Transform.z[attacker] as number,
      };
      const struck = (Combat.struck[attacker] ??= []);
      for (const target of fighters) {
        if (target === attacker || struck.includes(target)) continue;
        if (Combat.faction[target] === Combat.faction[attacker]) continue;
        const tc = Combat.state[target];
        if (!tc || tc.action === 'DEFEATED') continue;
        const contact = sweepStrike(
          origin,
          attack,
          c.attackYaw,
          c.elapsed - attack.windup,
          {
            x: Transform.x[target] as number,
            y: Transform.y[target] as number,
            z: Transform.z[target] as number,
            radius: Hitbox.radius[target] as number,
            height: Hitbox.height[target] as number,
          },
          ctx.config.combat,
        );
        if (!contact || blockedByWorld(ctx, origin, contact.point, contact.distance)) continue;
        struck.push(target);
        strike(ctx, attacker, target, attack, contact.location);
        // A parried strike stops there.
        if (c.action === 'STAGGER') break;
      }
    }
  },
});

/** ATTACK_STARTED and DODGE_STARTED for actions that began this tick. */
function announceStarts(ctx: SimContext, fighters: readonly number[]): void {
  for (const eid of fighters) {
    const c = ctx.c.Combat.state[eid];
    if (!c || c.elapsed !== 0) continue;
    if (c.action === 'DODGE') {
      ctx.events.emit({ type: 'DODGE_STARTED', tick: ctx.tick, entityId: eid });
    } else if ((c.action === 'LIGHT_ATTACK' || c.action === 'HEAVY_ATTACK') && c.attack) {
      ctx.events.emit({
        type: 'ATTACK_STARTED',
        tick: ctx.tick,
        entityId: eid,
        attack: c.attack.kind,
        windupMs: c.attack.windup * TICK_MS,
        activeMs: c.attack.active * TICK_MS,
        recoveryMs: c.attack.recovery * TICK_MS,
      });
    }
  }
}

/** Whether static geometry stands between the strike's origin and where it touched. */
function blockedByWorld(
  ctx: SimContext,
  origin: { x: number; y: number; z: number },
  point: { x: number; y: number; z: number },
  distance: number,
): boolean {
  if (distance < 1e-6) return false;
  const dx = (point.x - origin.x) / distance;
  const dy = (point.y - origin.y) / distance;
  const dz = (point.z - origin.z) / distance;
  return ctx.physics.castStaticRay(origin.x, origin.y, origin.z, dx, dy, dz, distance) !== null;
}

function strike(
  ctx: SimContext,
  attacker: number,
  target: number,
  attack: ResolvedAttack,
  location: 'HEAD' | 'TORSO' | 'LEGS',
): void {
  const { Combat, Health, Transform, Stamina, DamageResistance } = ctx.c;
  const config = ctx.config.combat;
  const tc = Combat.state[target]!;
  const defender: Defender = {
    combat: tc,
    yaw: Transform.yaw[target] as number,
    x: Transform.x[target] as number,
    z: Transform.z[target] as number,
    stamina: Stamina.current[target] ?? 0,
    armor: DamageResistance.armor[target] ?? 0,
    resist: DamageResistance.resist[target] ?? NO_RESIST,
  };
  const outcome = resolveHit(
    defender,
    Transform.x[attacker] as number,
    Transform.z[attacker] as number,
    attack,
    config,
  );
  const { tick, events } = ctx;
  if (outcome.kind === 'EVADED') {
    events.emit({ type: 'ATTACK_EVADED', tick, entityId: target, sourceId: attacker });
    return;
  }
  if (outcome.kind === 'PARRIED') {
    events.emit({ type: 'ATTACK_PARRIED', tick, entityId: target, sourceId: attacker });
    stagger(Combat.state[attacker]!, outcome.attackerStagger);
    events.emit({
      type: 'ENTITY_STAGGERED',
      tick,
      entityId: attacker,
      sourceId: target,
      durationMs: outcome.attackerStagger * TICK_MS,
    });
    return;
  }
  if (outcome.staminaCost > 0 && Stamina.current[target] !== undefined) {
    const left = Math.max(0, (Stamina.current[target] as number) - outcome.staminaCost);
    Stamina.current[target] = left;
    Stamina.sinceDrain[target] = 0;
    if (left === 0) Stamina.exhausted[target] = true;
  }
  const health = Math.max(0, (Health.current[target] as number) - outcome.amount);
  Health.current[target] = health;
  events.emit({
    type: 'ENTITY_DAMAGED',
    tick,
    entityId: target,
    sourceId: attacker,
    amount: outcome.amount,
    damageType: attack.damageType,
    hitLocation: location,
    blocked: outcome.blocked,
    health,
  });
  if (health === 0) {
    defeat(tc);
    events.emit({ type: 'ENTITY_DEFEATED', tick, entityId: target, sourceId: attacker });
    return;
  }
  if (outcome.stagger > 0) {
    stagger(tc, outcome.stagger);
    events.emit({
      type: 'ENTITY_STAGGERED',
      tick,
      entityId: target,
      sourceId: attacker,
      durationMs: outcome.stagger * TICK_MS,
    });
  }
}

const NO_RESIST = { PHYSICAL: 0, FIRE: 0, LIGHT: 0 } as const;
