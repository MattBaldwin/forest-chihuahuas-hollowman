import { INPUT_BUTTON } from '@fch/protocol';
import { goTo, PACED_WITHIN, type AiView, type Brain } from './brain';

/**
 * A crew member in a fight (#481, the owner: "follow the player AND BE PART OF THE FIGHT"), as the
 * game's camera sees it. It keeps to the foe's flank on a side the camera sees: off the line from
 * the camera through its owner to the foe, and across from its owner when they step to one side.
 * It is never still there: it circles a little to and fro, and now and then feints in. When its
 * bite is ready it darts in and bites (the moveset's wind-up is its crouch, its lunge the leap),
 * hangs on through the bite's recovery, then springs back out to its flank. A blow the foe begins
 * at it, it mostly gets out from under. The damage is the bite's, as before: only where it stands
 * between bites is new.
 */

/** How far from the foe it circles, metres (centre to centre). */
export const CIRCLE_AT = 1.3;
/** It springs back to a little further out, metres... */
const SPRINGS_TO = 1.6;
/** ...for this long after a bite, seconds. */
export const BACK_SECONDS = 0.25;
/** The second pair of a crew rests this long after a bite before it may go in again, seconds: it circles and waits on the first. */
const SECOND_REST_SECONDS = 3;
/** The first pair rests this long after a bite, seconds, circling to its next side. */
const REST_SECONDS = 2;
/** How far round it swings to and fro at its flank, radians, and once in how long, seconds. */
const SWING = 0.4;
const SWING_SECONDS = 1.4;
/**
 * The crew takes its bites in turn (#465): for this long after an opening, the members that bit more
 * lately give way to one ready that bit longer ago, seconds; after it anyone ready may.
 */
const TURN_GRACE_SECONDS = 0.6;
/** It goes in from no further than this from the foe, metres. */
const GOES_IN_FROM = 3;
/** A feint: this near the foe, metres, for this long, seconds; about this often, per second. */
const FEINT_TO = 0.95;
const FEINT_SECONDS = 0.25;
const FEINTS_PER_SECOND = 0.3;
/** Its owner is to one side of the foe past this, metres (across the camera's view): it takes the other. */
const OWNER_ASIDE = 0.5;
/** Its flank is pulled this much towards the camera, so the foe's body never hides it. */
const TOWARDS_CAMERA = 0.15;
/** The second pair of a crew stands this much further round from the camera, radians. */
const SECOND_PAIR = 0.7;
/** Of blows the foe begins at it, it gets out from under this share. */
export const DODGES = 0.75;
/** It dodges when the blow at it lands within this, seconds (the dodge guards from 0.05 s to 0.3 s). */
const DODGE_BEFORE = 0.15;
/** Going in, it gives up after this long and circles again, seconds. */
const GOING_IN_SECONDS = 1.5;

export interface CrewFight {
  step: 'CIRCLE' | 'IN' | 'BACK' | 'FEINT';
  /** Its side of the foe across the camera's view: 1 its right, -1 its left. */
  side: 1 | -1;
  until: number;
  /** It was in a bite last tick. */
  biting: boolean;
  /** Whether it gets out from under the blow now begun at it. */
  dodges: boolean;
  /** It may not go in again before this tick (the second pair rests between bites). */
  restUntil: number;
  /** The foe was striking at it last tick. */
  struckAt: boolean;
}

/**
 * Whether another crew member could take a bite now (#465: the crew's turn goes round those ready):
 * not in one, rested, free, and near its foe. One resting or far off does not hold the turn.
 */
function readyToBite(o: Brain, v: AiView): boolean {
  if (o.attacking || o.target === null || !o.crewFight) return false;
  if (v.tick < o.attackReadyAt || v.tick < o.crewFight.restUntil || !v.free(o.eid)) return false;
  // It must hold the foe's turn to strike and have room to (#372), or it would only hold up the rest.
  if (o.turn !== o.target || !v.mayStrike(o, o.target)) return false;
  const me = v.position(o.eid);
  const foe = v.position(o.target);
  return !!me && !!foe && Math.hypot(foe.x - me.x, foe.z - me.z) <= GOES_IN_FROM;
}

/** A number in [0, 1) from two integers: the same every run, and no draw from the AI's stream. */
function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/**
 * One tick of a crew member's fight at its target. Returns null when it is not a crew member's
 * fight (the ordinary chase and attack go on); else the state it is in: `ATTACK` going in and
 * biting, `CHASE` round its flank.
 */
export function crewFight(b: Brain, v: AiView): 'CHASE' | 'ATTACK' | null {
  if (!b.follow || b.leader === null || b.target === null || b.def.flight) return null;
  const target = b.target;
  const foe = v.position(target);
  const me = v.position(b.eid);
  const lead = v.position(b.leader);
  if (!foe || !me || !lead || !v.targetable(target)) return null;
  const tick = v.tick;
  // The camera stands behind its owner, looking the way they face (yaw 0 faces -Z).
  const yaw = v.yaw(b.leader);
  const cx = -Math.sin(yaw);
  const cz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  // A crew's members pair off on either flank by their places round their owner (`slot`): the
  // second pair a little further round, behind the first.
  const mirrored = b.follow.slot < 0 ? -1 : 1;
  const further = Math.abs(b.follow.slot) < 2 ? SECOND_PAIR : 0;
  const f: CrewFight =
    b.crewFight ??
    (b.crewFight = {
      step: 'CIRCLE',
      side: ((me.x - foe.x) * rx + (me.z - foe.z) * rz >= 0 ? 1 : -1) * mirrored > 0 ? 1 : -1,
      until: tick,
      biting: false,
      dodges: false,
      restUntil: tick,
      struckAt: false,
    });
  const aside = (lead.x - foe.x) * rx + (lead.z - foe.z) * rz;
  if (aside > OWNER_ASIDE) f.side = -1;
  else if (aside < -OWNER_ASIDE) f.side = 1;
  // Its flank, pulled towards the camera, and its swing to and fro about it.
  const side = f.side * mirrored;
  const fx = rx * side - cx * TOWARDS_CAMERA;
  const fz = rz * side - cz * TOWARDS_CAMERA;
  const phase = (2 * Math.PI * tick) / v.ticks(SWING_SECONDS) + b.eid;
  const a = Math.atan2(fz, fx) + side * further + SWING * Math.sin(phase);
  const spot = (r: number) => {
    const s = { x: foe.x + Math.cos(a) * r, z: foe.z + Math.sin(a) * r };
    return v.walkable(b, s)
      ? s
      : { x: foe.x + (me.x - foe.x) * 1.2, z: foe.z + (me.z - foe.z) * 1.2 };
  };
  b.face = { x: foe.x, z: foe.z };
  // In a bite: it hangs on till it is over.
  if (b.attacking) {
    f.biting = true;
    goTo(b, null, 'STOP');
    return 'ATTACK';
  }
  if (f.biting) {
    f.biting = false;
    f.step = 'BACK';
    f.until = tick + v.ticks(BACK_SECONDS);
    f.restUntil = tick + v.ticks(further > 0 ? SECOND_REST_SECONDS : REST_SECONDS);
  }
  // A blow begun at it: most it gets out from under, with a dodge just before it lands (its
  // guard against blows is the dodge's, through the combat rules).
  const lands = v.blowLandsIn?.(target, b.eid) ?? null;
  if (lands !== null && !f.struckAt) f.dodges = hash(b.eid, tick) < DODGES;
  f.struckAt = lands !== null;
  if (lands !== null && f.dodges && lands <= DODGE_BEFORE && v.free(b.eid)) {
    f.dodges = false;
    f.step = 'BACK';
    f.until = tick + v.ticks(BACK_SECONDS);
    goTo(b, spot(SPRINGS_TO), 'RUN');
    b.buttons = INPUT_BUTTON.DODGE;
    return 'CHASE';
  }
  // It keeps its owner's pace (#465): between the owner's blows it fights on without biting.
  // A foe on its owner or on one of the crew in the fight (the same for every member).
  const fought =
    v.attackersOf(b.leader).length > 0 ||
    (v.crewFighting?.(b.leader) ?? []).some((o) => v.attackersOf(o.eid).length > 0);
  // Commanded (#465): it keeps its owner's pace while he is by its fight (near its foe, or in the
  // camp it guards); away from him it bites as it can.
  const pace = commandedFree(b, v) ? null : (v.crewPace?.(b.leader, fought) ?? null);
  switch (f.step) {
    case 'BACK':
      goTo(b, spot(SPRINGS_TO), 'RUN');
      if (tick >= f.until) f.step = 'CIRCLE';
      return 'CHASE';
    case 'FEINT':
      goTo(b, spot(FEINT_TO), 'RUN');
      if (tick >= f.until) f.step = 'CIRCLE';
      return 'CHASE';
    case 'IN': {
      if (tick >= f.until || b.turn !== target) {
        f.step = 'CIRCLE';
        break;
      }
      if (v.toBody(b.eid, target) <= v.attackReach(b) && v.free(b.eid) && v.mayStrike(b, target)) {
        goTo(b, null, 'STOP');
        b.turnUntil = tick;
        if (pace) v.spendCrewPace?.(b.leader, pace.openedAt);
        b.lastBiteAt = tick;
        // Its bites as its ordinary attack picks them: heavy now and then (damage as before).
        b.buttons =
          v.rng.next() < b.def.ai.heavyAttackShare
            ? INPUT_BUTTON.ATTACK_HEAVY
            : INPUT_BUTTON.ATTACK_LIGHT;
      } else goTo(b, foe, 'RUN');
      return 'ATTACK';
    }
    default:
      break;
  }
  // One bite an opening for the whole crew, and the crew takes them in turn: of those in the fight,
  // the one that bit longest ago (#465).
  const mine = b.lastBiteAt ?? -1;
  const myTurn =
    !pace ||
    // Nobody else took it in time: anyone may, so no opening is lost.
    tick - pace.openedAt >= v.ticks(TURN_GRACE_SECONDS) ||
    !(v.crewFighting?.(b.leader) ?? []).some(
      (o) =>
        o !== b &&
        readyToBite(o, v) &&
        ((o.lastBiteAt ?? -1) < mine || ((o.lastBiteAt ?? -1) === mine && o.eid < b.eid)),
    );
  const mayBite = !pace || (pace.bites && myTurn);
  const ready =
    mayBite &&
    tick >= b.attackReadyAt &&
    tick >= f.restUntil &&
    v.free(b.eid) &&
    b.turn === target &&
    v.mayStrike(b, target);
  const there = spot(CIRCLE_AT);
  if (ready && Math.hypot(foe.x - me.x, foe.z - me.z) <= GOES_IN_FROM) {
    f.step = 'IN';
    f.until = tick + v.ticks(GOING_IN_SECONDS);
    goTo(b, foe, 'RUN');
    return 'ATTACK';
  }
  const feints = !mayBite && pace ? pace.feintsPerSecond : FEINTS_PER_SECOND;
  if (hash(b.eid, tick) < feints / v.ticks(1)) {
    f.step = 'FEINT';
    f.until = tick + v.ticks(FEINT_SECONDS);
  }
  goTo(b, there, 'RUN');
  return 'CHASE';
}

/** A commanded member away from its owner's fight (#465): it bites as it can. */
function commandedFree(b: Brain, v: AiView): boolean {
  const order = b.order ?? null;
  if (!order || b.leader === null) return false;
  const lead = v.position(b.leader);
  if (!lead) return true;
  if (order.camp)
    return Math.hypot(lead.x - order.camp.x, lead.z - order.camp.z) > order.camp.radius;
  const foe = b.target === null ? null : v.position(b.target);
  return !foe || Math.hypot(lead.x - foe.x, lead.z - foe.z) > PACED_WITHIN;
}
