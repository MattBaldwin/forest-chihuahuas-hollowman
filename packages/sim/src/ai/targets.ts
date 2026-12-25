import type { Components } from '../components';

/**
 * Whether an enemy may go after `eid` at all (#44). The one place the AI asks about downed and
 * dead fighters: up (not `DEFEATED`, which is how #42 marks a downed player) with health left, and
 * a player only while connected. A revived or respawned player is a target again
 * (tests/downed-ai.test.ts).
 */
export function isTargetable(c: Components, eid: number): boolean {
  const combat = c.Combat.state[eid];
  if (!combat || combat.action === 'DEFEATED') return false;
  if (!((c.Health.current[eid] ?? 0) > 0)) return false;
  if (c.Player.playerId[eid] !== undefined && c.Player.connected[eid] !== true) return false;
  return true;
}

/** Whether `a` and `b` fight on different sides. */
export function hostile(c: Components, a: number, b: number): boolean {
  const fa = c.Combat.faction[a];
  const fb = c.Combat.faction[b];
  return fa !== undefined && fb !== undefined && fa !== fb;
}
