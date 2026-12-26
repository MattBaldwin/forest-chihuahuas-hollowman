import { goTo, type AiState } from '../brain';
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
      press(b, v, target);
      return undefined;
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
    goTo(b, at ? { x: at.x, z: at.z } : b.lastKnown, 'RUN');
    b.face = null;
    return undefined;
  },
};
