import { TICK_MS, type DamageImmunity } from '@fch/protocol';
import { hasComponent, query } from 'bitecs';
import { PLAYER_HEIGHT } from '../combat/bodies';
import {
  combatPhase,
  defeat,
  stagger,
  type CombatMotion,
  type ResolvedAttack,
} from '../combat/combat';
import {
  resolveHit,
  strikeHeight,
  sweepStrike,
  type Defender,
  type HitOutcome,
} from '../combat/hits';
import { defineSystem, type SimContext } from './types';

/**
 * Lands strikes (#39, ADR 0031). For each fighter on an active tick of an attack, sweeps the
 * strike against every hostile fighter's hitbox, stops it at walls, and resolves what touched:
 * dodge invulnerability, parry (the attacker reels), block (costs the blocker stamina; a guard
 * that runs dry breaks), or a clean hit. Damage, staggers and defeats are decided here, on the
 * authority, and announced as events.
 *
 * A tick's strikes are simultaneous: every active attacker's contacts are found first, against
 * the state everyone had at the start of the tick, and only then applied (in entity-id order, so
 * the outcome is deterministic). Two fighters that strike each other on the same tick both land,
 * whichever has the lower id.
 */
export const combatHitsSystem = defineSystem({
  name: 'combat-hits',
  stage: 'GAMEPLAY',
  order: 0,
  setup: () => (ctx) => {
    const { Combat, Health, Transform, Hitbox, Mover } = ctx.c;
    const fighters = [...query(ctx.world, [Combat, Health, Transform, Hitbox])].sort(
      (a, b) => a - b,
    );
    announceStarts(ctx, fighters);
    // 1. Who touches whom, against the start of the tick.
    const contacts: Contact[] = [];
    for (const attacker of fighters) {
      const c = Combat.state[attacker];
      if (!c || combatPhase(c) !== 'ACTIVE') continue;
      const attack = c.attack as ResolvedAttack;
      const feetY = Transform.y[attacker] as number;
      const { strikeHeightFraction, flatHeightFraction } = ctx.config.combat;
      const shoulder = {
        x: Transform.x[attacker] as number,
        y:
          feetY +
          (Hitbox.height[attacker] as number) *
            (attack.flat ? flatHeightFraction : strikeHeightFraction),
        z: Transform.z[attacker] as number,
      };
      const struck = (Combat.struck[attacker] ??= []);
      for (const target of fighters) {
        if (target === attacker || struck.includes(target)) continue;
        if (Combat.faction[target] === Combat.faction[attacker]) continue;
        const tc = Combat.state[target];
        if (!tc) continue;
        // A downed player can still be struck: each blow brings their bleed-out closer (#42).
        const down = tc.action === 'DEFEATED';
        if (down && !ctx.downed?.isDowned(target)) continue;
        // Somebody in a fire's safe ground is out of reach of all who fear it (#394).
        const x = Transform.x[target] as number;
        const z = Transform.z[target] as number;
        if (ctx.ai?.spares(attacker, x, z, target)) continue;
        const body = {
          x,
          y: Transform.y[target] as number,
          z,
          radius: Hitbox.radius[target] as number,
          height: Hitbox.height[target] as number,
        };
        // Swung at this target's height, as far as the attacker's body and reach allow (#330). A
        // flat swing goes for the target as it stands, and so over one who crouches (#333).
        const aimedAt =
          attack.flat && hasComponent(ctx.world, target, Mover)
            ? { ...body, height: PLAYER_HEIGHT }
            : body;
        const origin = {
          ...shoulder,
          y: strikeHeight(
            { feetY, shoulderY: shoulder.y, reach: attack.reach, hitRadius: attack.hitRadius },
            aimedAt,
          ),
        };
        const contact = sweepStrike(
          origin,
          attack,
          c.attackYaw,
          c.elapsed - attack.windup,
          body,
          ctx.config.combat,
        );
        if (!contact || blockedByWorld(ctx, origin, contact.point)) continue;
        // The target itself must be in reach of the shoulder, not only the strike: a wall beside
        // the strike's path, between the attacker and the target, stops it too.
        const axis = { x: body.x, y: clamp(origin.y, body.y, body.y + body.height), z: body.z };
        if (blockedByWorld(ctx, origin, axis)) continue;
        struck.push(target);
        if (down) {
          ctx.downed?.hit(target);
          continue;
        }
        contacts.push({ attacker, target, attack, location: contact.location });
      }
    }
    // 2. What the contacts do. Defenders are judged as they stood at the start of the tick.
    const before = new Map<number, CombatMotion>();
    for (const { target } of contacts) {
      if (!before.has(target)) before.set(target, { ...(Combat.state[target] as CombatMotion) });
    }
    const parried = new Set<number>();
    for (const hit of contacts) {
      // A parried strike stops there; a target already defeated this tick takes no more.
      if (parried.has(hit.attacker) || Health.current[hit.target] === 0) continue;
      const outcome = strike(ctx, hit, before.get(hit.target) as CombatMotion);
      if (outcome === 'PARRIED') parried.add(hit.attacker);
    }
  },
});

interface Contact {
  attacker: number;
  target: number;
  attack: ResolvedAttack;
  location: 'HEAD' | 'TORSO' | 'LEGS';
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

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
        move: c.attack.move,
        ...(c.attack.step ? { step: c.attack.step } : {}),
        reach: c.attack.reach,
        yaw: ctx.c.Transform.yaw[eid] as number,
        ...withTurnRate(ctx.ai?.attackTurnRate(eid)),
      });
    }
  }
}

const immunity = (immune: DamageImmunity | undefined) => (immune ? { immune } : {});

const withTurnRate = (turnRate: number | undefined) => (turnRate === undefined ? {} : { turnRate });

/** Whether static geometry stands between the strike's origin and `point`. */
function blockedByWorld(
  ctx: SimContext,
  origin: { x: number; y: number; z: number },
  point: { x: number; y: number; z: number },
): boolean {
  const distance = Math.hypot(point.x - origin.x, point.y - origin.y, point.z - origin.z);
  if (distance < 1e-6) return false;
  const dx = (point.x - origin.x) / distance;
  const dy = (point.y - origin.y) / distance;
  const dz = (point.z - origin.z) / distance;
  return ctx.physics.castStaticRay(origin.x, origin.y, origin.z, dx, dy, dz, distance) !== null;
}

/** Apply one contact; `stood` is the target's combat state at the start of the tick. */
function strike(ctx: SimContext, hit: Contact, stood: CombatMotion): HitOutcome['kind'] {
  const { attacker, target, attack, location } = hit;
  const { Combat, Health, Transform, Stamina, DamageResistance } = ctx.c;
  const config = ctx.config.combat;
  const tc = Combat.state[target]!;
  const defender: Defender = {
    combat: stood,
    yaw: Transform.yaw[target] as number,
    x: Transform.x[target] as number,
    z: Transform.z[target] as number,
    stamina: Stamina.current[target] ?? 0,
    armor: DamageResistance.armor[target] ?? 0,
    resist: DamageResistance.resist[target] ?? NO_RESIST,
    area: DamageResistance.area[target],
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
    return outcome.kind;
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
    return outcome.kind;
  }
  if (outcome.staminaCost > 0 && Stamina.current[target] !== undefined) {
    const left = Math.max(0, (Stamina.current[target] as number) - outcome.staminaCost);
    Stamina.current[target] = left;
    Stamina.sinceDrain[target] = 0;
    if (left === 0) Stamina.exhausted[target] = true;
  }
  pushBack(ctx, hit, outcome.blocked);
  const health = Math.max(
    Health.floor[target] ?? 0,
    (Health.current[target] as number) - outcome.amount,
  );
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
    ...immunity(ctx.ai?.immunity(target)),
  });
  if (health === 0) {
    defeat(tc);
    events.emit({ type: 'ENTITY_DEFEATED', tick, entityId: target, sourceId: attacker });
    return outcome.kind;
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
  return outcome.kind;
}

/** The share of a blow's push that gets through a block. */
const BLOCKED_PUSH = 0.35;
/** How far inside the attacker's reach a chain keeps its target (m). */
const CHAIN_MARGIN = 0.08;
/** The farthest a blow throws a light body, m (#486). */
const THROWN_MOST = 2;

/** The target gives ground, straight away from the attacker (`knockback` system). */
function pushBack(ctx: SimContext, { attacker, target, attack }: Contact, blocked: boolean): void {
  if (!attack.knockback || hasComponent(ctx.world, target, ctx.c.Player)) return;
  const { Transform, Combat } = ctx.c;
  const x = (Transform.x[target] as number) - (Transform.x[attacker] as number);
  const z = (Transform.z[target] as number) - (Transform.z[attacker] as number);
  const d = Math.hypot(x, z);
  if (d < 1e-6) return;
  let far = attack.knockback * (blocked ? BLOCKED_PUSH : 1);
  const inChain = (attack.step ?? 0) + 1 < (attack.steps ?? 1);
  // A blow that ends a chain or stands alone throws a light body further (#486: a Rattler under
  // a sweep), up to THROWN_MOST. Inside a chain the push keeps its size: it is held in reach.
  const weight = (ctx.c.CombatProfile.weight[target] as number | undefined) ?? 1;
  if (!inChain && weight < 1) far = Math.min(far / weight, Math.max(far, THROWN_MOST));
  // A blow inside a chain never knocks its target out of the reach of the next one.
  if (inChain) {
    const reach = attack.reach + attack.hitRadius + (ctx.c.Hitbox.radius[target] as number);
    far = Math.min(far, Math.max(0, reach - CHAIN_MARGIN - d));
  }
  const k = far / d;
  Combat.push[target] = { x: x * k, z: z * k, ticks: 0 };
}

const NO_RESIST = { PHYSICAL: 0, FIRE: 0, LIGHT: 0 } as const;
