import { goTo, type AiState, type AiView, type Brain } from '../brain';
import { press, pressAt } from '../press';

/** It presses round a target seen this lately (ticks); else it goes to where it was. */
const PRESSES = 10;
/** Spreads swarmers' places round a ring evenly whatever their number (radians). */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** How far round from its approach a swarmer's place may be, radians (120°). */
const SLOT_SWING = (2 * Math.PI) / 3;
/** Within this of its place, metres, a swarmer goes straight in. */
const SLOT_REACHED = 1;
/** How long past the time it should take to get there a swarmer keeps running for its place
 * before going straight in, seconds. */
const SLOT_SECONDS = 2;
/** How far outside the camp fire's keep-out it stands or prowls, metres (#52). */
const FIRE_EDGE = 0.3;
/** Prowling round the fire's edge: each goal this far on along it, metres. */
const PROWL_STEP = 1.5;
/** ...pacing back and forth up to this far either side of its target, metres along the edge. */
const PROWL_SWING = 3;
/** About a player's body radius, metres: how far the target's edge lies inside its centre. */
const TARGET_BODY = 0.35;

/**
 * Runs at its target: at it while it is seen, otherwise to where it was last known. Attacks once
 * in range and it is its turn (#372); gives up past its leash or once the trail goes cold, and never chases a target it may
 * not (#42 decides who is down, through `targetable`).
 */
export const chase: AiState = {
  name: 'CHASE',
  enter(b, v) {
    // A swarmer's place round its target (#49): within 120° either side of where it comes from,
    // spread by its id, fixed for this chase.
    b.swarmSlot = null;
    const me = v.position(b.eid);
    const there = b.target !== null ? v.position(b.target) : null;
    if (!b.def.ai.swarm || !me || !there) return;
    const from = Math.atan2(me.z - there.z, me.x - there.x);
    const spread = ((b.eid * GOLDEN_ANGLE) % (2 * Math.PI)) / (2 * Math.PI);
    b.swarmSlot = from + (spread * 2 - 1) * SLOT_SWING;
    const ring = b.def.ai.swarm.spread * 2;
    const slot = {
      x: there.x + Math.cos(b.swarmSlot) * ring,
      z: there.z + Math.sin(b.swarmSlot) * ring,
    };
    const run = Math.hypot(slot.x - me.x, slot.z - me.z) / Math.max(0.1, b.def.runSpeed);
    b.swarmUntil = v.tick + v.ticks(run + SLOT_SECONDS);
  },
  tick(b, v) {
    const target = b.target;
    if (target === null || !v.targetable(target)) {
      b.target = null;
      return b.lastKnown ? 'INVESTIGATE' : 'IDLE';
    }
    const me = v.position(b.eid);
    if (!me) return undefined;
    if (Math.hypot(me.x - b.home.x, me.z - b.home.z) > b.def.ai.leashRadius) {
      b.awareness.clear();
      b.target = null;
      b.lastKnown = null;
      b.returning = true;
      goTo(b, b.home, 'WALK');
      return 'PATROL';
    }
    const memory = v.ticks(b.def.perception.memorySeconds);
    if (v.tick - b.seenAt > memory) return 'INVESTIGATE';
    const near = v.toBody(b.eid, target);
    // Not its turn (#372): it presses round its target instead.
    if (b.turn !== target && near <= pressAt(b, v) + 0.35 && v.tick - b.seenAt <= PRESSES) {
      b.swarmSlot = null;
      if (press(b, v, target)) return undefined;
    }
    if (b.turn === target && near <= v.attackReach(b)) return 'ATTACK';
    // Seen this perception: run at it; heard or lost for a moment: to where it was.
    const at = v.tick - b.seenAt <= v.config.perceptionEveryTicks ? v.position(target) : null;
    // A swarmer (#49) first runs to its own place on a ring round the target, so a pack comes
    // in from every side, then goes straight in. It gives the place up, for this chase, once it
    // is there, already nearer the target than the ring, out of time, or the place is somewhere
    // it cannot stand (water, light) or get to (beyond a wall): it never circles instead of biting.
    const swarm = b.def.ai.swarm;
    if (at && swarm && b.swarmSlot !== null) {
      const ring = swarm.spread * 2;
      const slot = {
        x: at.x + Math.cos(b.swarmSlot) * ring,
        z: at.z + Math.sin(b.swarmSlot) * ring,
      };
      const keep =
        v.tick < b.swarmUntil &&
        !b.blocked &&
        Math.hypot(me.x - at.x, me.z - at.z) > ring &&
        Math.hypot(me.x - slot.x, me.z - slot.z) > SLOT_REACHED &&
        v.walkable(b, slot);
      if (keep) {
        goTo(b, slot, 'RUN');
        b.face = null;
        return undefined;
      }
      b.swarmSlot = null;
    }
    const aim = at ? { x: at.x, z: at.z } : b.lastKnown;
    if (aim && besideFire(b, v, me, aim)) return undefined;
    goTo(b, aim, 'RUN');
    b.face = null;
    return undefined;
  },
};

/** An angle in (−π, π]. */
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The campfire rule (#52) for a chaser that fears fire, whose target stands inside the fire's
 * keep-out. If it could strike from the nearest point on the edge, it goes there (and attacks
 * from outside). If not, it prowls: it comes round the edge to the target's side, then paces back
 * and forth along it at a walk, watching, never running on the spot. Returns whether it did.
 */
function besideFire(
  b: Brain,
  v: AiView,
  me: { x: number; z: number },
  aim: { x: number; z: number },
): boolean {
  const out = v.keepOut(b);
  if (!out) return false;
  const edge = out.r + FIRE_EDGE;
  const fromCentre = Math.hypot(aim.x - out.x, aim.z - out.z);
  if (fromCentre >= edge) return false;
  const towards =
    fromCentre > 1e-3
      ? Math.atan2(aim.z - out.z, aim.x - out.x)
      : Math.atan2(me.z - out.z, me.x - out.x);
  const ring = (a: number) => ({ x: out.x + Math.cos(a) * edge, z: out.z + Math.sin(a) * edge });
  if (edge - fromCentre - TARGET_BODY <= v.attackReach(b)) {
    goTo(b, ring(towards), 'RUN');
    b.face = null;
    return true;
  }
  const mine = Math.atan2(me.z - out.z, me.x - out.x);
  const step = PROWL_STEP / edge;
  const swing = PROWL_SWING / edge;
  const off = wrap(towards - mine);
  let next: number;
  if (Math.abs(off) > swing) {
    next = mine + Math.sign(off) * step;
  } else {
    if (Math.abs(wrap(mine + b.prowlDir * step - towards)) > swing) b.prowlDir = -b.prowlDir;
    next = mine + b.prowlDir * step;
  }
  goTo(b, ring(next), 'WALK');
  b.face = { x: aim.x, z: aim.z };
  return true;
}
