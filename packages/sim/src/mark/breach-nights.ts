import type { Phase } from '@fch/protocol';
import type { Rng } from '@fch/shared';

/**
 * When the strong kind may charge into the firelight (#482; the enemy's `entersFirelight`, the
 * night's `waves.breaches`). Rare: at nightfall the night draws how many it may have (at most
 * `earlyMost` through night `earlyThroughNight`, `laterMost` after, each only with `chance`, so
 * some nights have none) and, for each, the moment from which it may come, each in its own
 * share of the night between `notFirstSeconds` after nightfall and `notLastSeconds` before dawn. When that moment has come,
 * nobody has gone down nor been let be within `afterMercySeconds`, no other is charging and the
 * last was `gapSeconds` ago, the one of a kind that may, after a player in the fire's safe ground,
 * nearest the edge, is sent in (announced first: the runtime's `startBreach`).
 */

export interface BreachRules {
  readonly earlyThroughNight: number;
  readonly earlyMost: number;
  readonly laterMost: number;
  readonly chance: number;
  readonly notFirstSeconds: number;
  readonly notLastSeconds: number;
  readonly afterMercySeconds: number;
  readonly gapSeconds: number;
}

export interface BreachNightDeps {
  readonly rules: BreachRules;
  readonly rng: Rng;
  readonly dt: number;
  readonly phase: () => Phase;
  /** Which night it is: 1 on the first. */
  readonly night: () => number;
  /** Seconds since nightfall, and to dawn. */
  readonly nightSeconds: () => { since: number; left: number };
  /** Whether a mercy holds now: someone down, or the peace after it. */
  readonly mercy: () => boolean;
  readonly breachers: (night: number, within: number) => readonly { eid: number; target: number }[];
  readonly startBreach: (eid: number, target: number) => void;
  readonly breaching: () => number | null;
}

/** It is sent in from no further off the light's edge than this, metres. */
export const BREACH_FROM_WITHIN = 10;

export interface BreachNights {
  /** Once a tick, before the creatures think. */
  tick(tick: number): void;
  /** Tonight's charges still to come, each from the second of the night given (tests, tools). */
  planned(): readonly number[];
}

export function createBreachNights(deps: BreachNightDeps): BreachNights {
  let plannedFor = -1;
  let plan: number[] = [];
  let lastAt = -Infinity;
  let mercyAt = -Infinity;

  const planNight = (night: number): void => {
    const r = deps.rules;
    const most = night <= r.earlyThroughNight ? r.earlyMost : r.laterMost;
    const { since, left } = deps.nightSeconds();
    const from = r.notFirstSeconds;
    const to = Math.max(from, since + left - r.notLastSeconds);
    plan = [];
    // Each its own share of the night, so two can both come before dawn.
    const share = (to - from) / Math.max(1, most);
    for (let i = 0; i < most; i++) {
      // Both draws always, so one night's plan never shifts the next night's.
      const happens = deps.rng.next() < r.chance;
      const at = from + share * (i + deps.rng.next());
      if (happens) plan.push(at);
    }
    plannedFor = night;
  };

  return {
    tick(tick) {
      if (deps.mercy()) mercyAt = tick;
      if (deps.phase() !== 'NIGHT') {
        plannedFor = -1;
        plan = [];
        return;
      }
      const night = deps.night();
      if (plannedFor !== night) planNight(night);
      if (plan.length === 0 || deps.breaching() !== null) return;
      const r = deps.rules;
      const { since, left } = deps.nightSeconds();
      if (since < plan[0]! || left < r.notLastSeconds) return;
      if ((tick - mercyAt) * deps.dt < r.afterMercySeconds) return;
      if ((tick - lastAt) * deps.dt < r.gapSeconds) return;
      const who = deps.breachers(night, BREACH_FROM_WITHIN)[0];
      if (!who) return;
      deps.startBreach(who.eid, who.target);
      plan.shift();
      lastAt = tick;
    },
    planned: () => plan,
  };
}
