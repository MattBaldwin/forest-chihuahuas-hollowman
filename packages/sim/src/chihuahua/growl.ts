/*
 * The warning (#465): a crew member growls toward a threat it perceives that its owner cannot see.
 *
 * - **Who.** Any member, whatever its role: what it is alert to (`AiRuntime.alertTo`) counts.
 * - **At what.** Of those, the one nearest its owner that its owner cannot see now (the same view
 *   rule as anything observed, #45/#48), within `reach` metres of them.
 * - **What it says.** The way from the member to it, and a strength: 1 at its owner, 0 at `reach`.
 *   To its owner only. The enemy is not told and does nothing different: a warning, not a move.
 * - **How often.** It looks every `checkTicks` ticks, members on staggered ticks, and growls at
 *   most once in `everySeconds`, again while the threat stays hidden.
 *
 * Pure: the sim's companions call it with what it needs. Agent's choice for every number.
 */

/** The preset's `crew.inWorld.growl`. */
export interface GrowlRules {
  readonly everySeconds: number;
  readonly checkTicks: number;
  readonly reach: number;
}

/** What a member growls: the way to the threat (a unit vector) and how strong. */
export interface Growl {
  readonly foe: number;
  readonly dx: number;
  readonly dz: number;
  readonly strength: number;
}

/** Whether member `eid`, which last growled at `growledAt`, looks this tick. */
export function growlDue(
  rules: GrowlRules,
  eid: number,
  tick: number,
  growledAt: number,
  dt: number,
): boolean {
  return (tick + eid) % rules.checkTicks === 0 && (tick - growledAt) * dt >= rules.everySeconds;
}

/**
 * What a member at `me` growls at, for its owner at `owner`: of `foes` (what it is alert to), the
 * one nearest its owner, within reach, that `ownerSees` says they cannot see. Null if none.
 */
export function pickGrowl(
  rules: GrowlRules,
  me: { x: number; z: number },
  owner: { x: number; z: number },
  foes: readonly number[],
  position: (eid: number) => { x: number; z: number } | null,
  ownerSees: (eid: number) => boolean,
): Growl | null {
  let best: { foe: number; x: number; z: number } | null = null;
  let bestGap = Infinity;
  for (const foe of foes) {
    const p = position(foe);
    if (!p) continue;
    const gap = Math.hypot(p.x - owner.x, p.z - owner.z);
    // Lines of sight only for one nearer than the best so far.
    if (gap >= bestGap || gap >= rules.reach || ownerSees(foe)) continue;
    best = { foe, x: p.x, z: p.z };
    bestGap = gap;
  }
  if (!best) return null;
  const dx = best.x - me.x;
  const dz = best.z - me.z;
  const d = Math.hypot(dx, dz);
  return {
    foe: best.foe,
    dx: d > 1e-6 ? dx / d : 0,
    dz: d > 1e-6 ? dz / d : 0,
    strength: 1 - bestGap / rules.reach,
  };
}
