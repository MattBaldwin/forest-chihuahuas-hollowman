import { goTo, leashOf, type AiState, type AiView, type Brain } from '../brain';
import { crewFight } from '../crew-fight';
import {
  asNearAs,
  besieges,
  edgeSpot,
  FIRE_EDGE,
  WAITS_OUT,
  goesRound,
  inSight,
  placeInRow,
  roundTheLight,
  turnedBack,
} from '../firelight';
import { press, pressAt } from '../press';

/** It presses round a target seen this lately (ticks); else it goes to where it was. */
const PRESSES = 10;
/** Out of its sight this long, seconds, and not where it last was, its target has got away... */
const LOOKS_FOR_SECONDS = 1;
/** ...which it knows this near that place, metres. */
const THERE = 1;
/** Spreads swarmers' places round a ring evenly whatever their number (radians). */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** How far round from its approach a swarmer's place may be, radians (120°). */
const SLOT_SWING = (2 * Math.PI) / 3;
/** Within this of its place, metres, a swarmer goes straight in. */
const SLOT_REACHED = 1;
/** How long past the time it should take to get there a swarmer keeps running for its place
 * before going straight in, seconds. */
const SLOT_SECONDS = 2;
/** Prowling round the fire's edge: each goal this far on along it, metres. */
const PROWL_STEP = 1.5;
/** Several kept off the same target stand in a row, this far apart along the edge, metres... */
const ROW_GAP = 4;
/** ...each pacing up to this far either side of its place in it. */
const ROW_SWING = 1.3;
/** One alone paces back and forth up to this far either side of its target, metres along the edge. */
const PROWL_SWING = 2;
/** They gather where the one by the fire looks, and drift this far to and fro across it, metres... */
const DRIFT = 9;
/** ...once in this long, seconds: somebody always comes and goes at the edge of the light (#394). */
const DRIFT_SECONDS = 60;
/** It thinks again about where to prowl this often, ticks. */
const PROWL_TICKS = 6;
/** ...and where its place in the row is, this often. */
const PLACE_TICKS = 20;
/** Light it avoids reaches no further than this past the fire's keep-out, metres. */
export const LIGHT_REACHES = 8;
/** Struck from inside the light, it paces this much further out for a while, metres (#394). */
const GIVES_GROUND = 1.8;
/** Its row lies round his side of the fire, turned towards where he looks by this much at most, radians (#482). */
const LOOK_PULL = 0.6;
/** Waiting out past the edge (firelight.ts `WAITS_OUT`), it now and then darts in to the very edge and out again: per look for its place, and how long. */
const FEINTS = 0.2;
const FEINT_SECONDS = 0.6;
/** Followed home (#482): it paces this far either way across his way, metres, once in this long, seconds. */
const HOME_PACE = 1.8;
const HOME_PACE_SECONDS = 3;
/** ...and runs to its place there while further than this from it, metres. */
const HOME_RUNS_BEYOND = 1.5;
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
    b.siegeLook = v.tick;
    b.prowlAgain = v.tick;
    b.placeAgain = v.tick;
    b.siegeFrom = null;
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
    if (Math.hypot(me.x - b.home.x, me.z - b.home.z) > leashOf(b)) {
      b.awareness.clear();
      b.target = null;
      b.lastKnown = null;
      b.returning = true;
      goTo(b, b.home, 'WALK');
      return 'PATROL';
    }
    const memory = v.ticks(b.def.perception.memorySeconds);
    if (v.tick - b.seenAt > memory) return 'INVESTIGATE';
    // A crew member fights from its flank, where the camera sees it (#481).
    const fight = crewFight(b, v);
    if (fight) return fight === 'CHASE' ? undefined : 'ATTACK';
    const near = v.toBody(b.eid, target);
    // Not its turn (#372): it presses round its target instead.
    if (
      b.turn !== target &&
      !v.sheltered(b) &&
      near <= pressAt(b, v) + 0.35 &&
      v.tick - b.seenAt <= PRESSES
    ) {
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
    // Before a burning camp fire: no one where it last knew it to be, so it prowls on (#394).
    const lost = !at && besieges(b, v) && v.tick - b.seenAt > v.ticks(LOOKS_FOR_SECONDS);
    const gone = asNearAs(b, v, aim);
    if (lost && gone && Math.hypot(gone.x - me.x, gone.z - me.z) <= THERE) return 'INVESTIGATE';
    if (aim && besideFire(b, v, me, aim)) return undefined;
    if (aim && goesRound(b, v, me, aim)) return undefined;
    // The fire's light between it and them: round it, not into it (#482).
    const reach = b.def.light.kind === 'AVOID' ? LIGHT_REACHES : FIRE_EDGE;
    const round = aim && b.def.fearsFire ? roundTheLight(b, v, me, aim, reach) : null;
    goTo(b, round ?? aim, 'RUN');
    b.face = null;
    return undefined;
  },
};

/** An angle in (−π, π]. */
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The campfire rule (#52) for a chaser that fears fire, whose target stands inside the fire's
 * keep-out. Between the safe ground and the keep-out it goes to the nearest point on the edge and
 * strikes from there. Nobody in the safe ground is struck (#394); there it prowls: it comes round the edge to where the target looks, then paces
 * back and forth along it at a walk, watching, never running on the spot. One that avoids light keeps
 * out of the fire's as well, further out (`edgeSpot`). Returns whether it did.
 */
function besideFire(
  b: Brain,
  v: AiView,
  me: { x: number; z: number },
  aim: { x: number; z: number },
): boolean {
  const out = v.keepOut(b);
  if (!out) return false;
  const fromCentre = Math.hypot(aim.x - out.x, aim.z - out.z);
  if (fromCentre >= out.r + (b.def.light.kind === 'AVOID' ? LIGHT_REACHES : FIRE_EDGE))
    return false;
  b.face = { x: aim.x, z: aim.z };
  if (v.tick < b.prowlAgain && b.goal && !b.blocked) return true;
  const towards =
    fromCentre > 1e-3
      ? Math.atan2(aim.z - out.z, aim.x - out.x)
      : Math.atan2(me.z - out.z, me.x - out.x);
  const near = edgeSpot(b, v, towards, FIRE_EDGE);
  const edge = near ? Math.hypot(near.x - out.x, near.z - out.z) : out.r + FIRE_EDGE;
  if (fromCentre >= edge) return false;
  const feints = v.tick < (b.feintUntil ?? 0);
  const back = v.tick < b.waryUntil ? GIVES_GROUND : feints ? 0 : WAITS_OUT - FIRE_EDGE;
  const ring = (a: number) =>
    edgeSpot(b, v, a, FIRE_EDGE + back) ?? {
      x: out.x + Math.cos(a) * (edge + back),
      z: out.z + Math.sin(a) * (edge + back),
    };
  if (!v.sheltered(b) && edge - fromCentre - TARGET_BODY <= v.attackReach(b)) {
    goTo(b, near ?? ring(towards), 'RUN');
    b.face = null;
    return true;
  }
  // Followed home from its rush (#482): it keeps to the edge right before him, close enough to be
  // heard and seen, pacing to and fro across his way and darting in now and then.
  if (b.rushOn && b.rushOn.home !== null && b.rushOn.eid === b.target) {
    if (v.tick >= b.placeAgain) {
      b.placeAgain = v.tick + PLACE_TICKS;
      if (v.tick >= b.waryUntil && v.rng.next() < FEINTS)
        b.feintUntil = v.tick + v.ticks(FEINT_SECONDS);
    }
    const pace = HOME_PACE * Math.sin((2 * Math.PI * v.tick) / v.ticks(HOME_PACE_SECONDS) + b.eid);
    const spot = ring(towards + pace / edge);
    const far = Math.hypot(spot.x - me.x, spot.z - me.z) > HOME_RUNS_BEYOND;
    goTo(b, spot, far || feints ? 'RUN' : 'WALK');
    return true;
  }
  b.prowlAgain = v.tick + PROWL_TICKS;
  if (turnedBack(b, v, me)) return true;
  const mine = Math.atan2(me.z - out.z, me.x - out.x);
  // Several are spread along the edge in the order they stand in, so that none is in another's way.
  const yaw = v.looks(b.target as number);
  // Round his side of the fire, drawn towards where he looks, so that one is always in sight (#482).
  const seen = yaw === null ? towards : inSight(out, aim, yaw, edge);
  // By the fire itself every side is his: there, where he looks alone.
  const centre = Math.max(0, Math.min(1, (0.6 - fromCentre / edge) / 0.25));
  const most = LOOK_PULL + (Math.PI - LOOK_PULL) * centre;
  const pull = wrap(seen - towards);
  const before = towards + Math.max(-most, Math.min(most, pull));
  const row = v.inRow(b, b.target as number, out, before);
  if (v.tick >= b.placeAgain) {
    b.placeAgain = v.tick + PLACE_TICKS;
    if (v.tick >= b.waryUntil && v.rng.next() < FEINTS)
      b.feintUntil = v.tick + v.ticks(FEINT_SECONDS);
    const drift =
      yaw === null ? 0 : DRIFT * Math.sin((2 * Math.PI * v.tick) / v.ticks(DRIFT_SECONDS));
    const middle = before + drift / edge;
    b.prowlAt = placeInRow(b, v, middle, row, ROW_GAP / (out.r + FIRE_EDGE));
  }
  const place = b.prowlAt;
  const swing = (row.of > 1 ? ROW_SWING : PROWL_SWING) / edge;
  const step = PROWL_STEP / edge;
  const off = wrap(place - mine);
  if (Math.abs(off) > swing) b.prowlDir = Math.sign(off);
  const next = mine + b.prowlDir * step;
  const tooNear = back > 0 && Math.hypot(me.x - out.x, me.z - out.z) < edge + back / 2;
  goTo(b, ring(next), tooNear || feints ? 'RUN' : 'WALK');
  return true;
}
