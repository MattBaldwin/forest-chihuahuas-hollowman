import { INPUT_BUTTON } from '@fch/protocol';
import { goTo, type AiState } from '../brain';
import { crewFight } from '../crew-fight';

/** It fights on at a target this much further off than its reach; and one that cannot step. */
const SLACK = 1.25;
const HELD_SLACK = 1.1;
/** It turns on a crew member that bit it at most once in this long, seconds (#481). */
const SWIPES_EVERY = 4;

/**
 * In reach: faces the target and swings, light or heavy by its share, with a pause after each
 * attack. The combat core decides whether a swing lands; the AI only presses its buttons.
 */
export const attack: AiState = {
  name: 'ATTACK',
  enter(b) {
    goTo(b, null, 'STOP');
  },
  tick(b, v) {
    const target = b.target;
    if (target === null || !v.targetable(target)) {
      b.target = null;
      b.face = null;
      return 'IDLE';
    }
    const at = v.position(target);
    if (!at) return 'IDLE';
    // A crew member fights from its flank, where the camera sees it (#481).
    const fight = crewFight(b, v);
    if (fight) return fight === 'ATTACK' ? undefined : 'CHASE';
    b.face = { x: at.x, z: at.z };
    // Out of reach (with a little slack, so it does not flicker at the edge): close in again. One
    // held where it stands has no step to make up for that: it would strike the air (#372).
    const slack = b.watched ? HELD_SLACK : SLACK;
    if (v.toBody(b.eid, target) > v.attackReach(b) * slack && v.free(b.eid)) return 'CHASE';
    // The turn has passed to another (#372): back out of its way.
    if (b.turn !== target && v.free(b.eid) && !b.attacking && !b.watched) return 'CHASE';
    // A blow at a crew member that bit it (#481): aimed at it while it lasts, then back to its target.
    if (b.swipingAt != null) {
      const pest = b.attacking ? v.position(b.swipingAt) : null;
      if (pest) b.face = { x: pest.x, z: pest.z };
      else b.swipingAt = null;
    }
    // Now and then it turns on a crew member that bit it: it looks down and swipes at it, which
    // gives its target a moment (#481).
    const pest = b.follow ? null : (v.pest?.(b) ?? null);
    if (
      pest !== null &&
      v.tick >= (b.swipeAgainAt ?? 0) &&
      v.tick >= b.attackReadyAt &&
      v.free(b.eid) &&
      !b.attacking
    ) {
      const there = v.position(pest)!;
      b.face = { x: there.x, z: there.z };
      b.swipingAt = pest;
      b.swipeAgainAt = v.tick + v.ticks(SWIPES_EVERY);
      b.buttons = INPUT_BUTTON.ATTACK_LIGHT;
      return undefined;
    }
    if (
      v.tick >= b.attackReadyAt &&
      v.free(b.eid) &&
      !b.attacking &&
      b.turn === target &&
      v.mayStrike(b, target)
    ) {
      b.turnUntil = v.tick;
      // The first rusher of a step-out opens with its rushBlow (#482); dodged or blocked, the
      // rush is over and its blows go on as always.
      const opens =
        b.def.ai.rushBlow === 'HEAVY' &&
        !!b.rushOn &&
        !b.rushOn.struck &&
        b.rushOn.eid === target &&
        !!v.opensRush?.(target, b.eid);
      // The strong kind in the firelight (#482) strikes once, hard.
      const charge = b.breach?.stage === 'IN' && b.breach.target === target;
      b.buttons =
        opens || charge || v.rng.next() < b.def.ai.heavyAttackShare
          ? INPUT_BUTTON.ATTACK_HEAVY
          : INPUT_BUTTON.ATTACK_LIGHT;
    }
    return undefined;
  },
};
