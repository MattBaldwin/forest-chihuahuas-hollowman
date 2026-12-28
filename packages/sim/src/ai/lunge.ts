/**
 * How an AI attacker moves through its own swing (#369): it carries its run into the wind-up and
 * steps on through the strike, leading a target that moves away. The move caps how far it goes and
 * how far ahead it reckons (`AttackMove.lungeMax`, `leadMaxMs`); its body, turning no faster than
 * the attack lets it, says which way. So a dodge or a late step aside still beats it.
 */
import { TICK_MS } from '@fch/protocol';
import type { ResolvedAttack } from '../combat/combat';

/** What a lunge is reckoned from, along the way the attacker faces (m, m/s). */
export interface LungeSight {
  /** How far ahead the target is, centre to centre. */
  readonly ahead: number;
  /** How fast it moves away (negative: closer). */
  readonly away: number;
  /** How far ahead the attacker wants it when the strike lands. */
  readonly want: number;
}

/**
 * The speed (m/s) an attacker goes forward at this tick, `elapsed` ticks into the attack, having
 * already gone `gone` metres in it. In the wind-up, as fast as brings the target to `want` by the
 * first tick of the strike; in the strike, as fast as keeps it there. Never faster than it runs,
 * never backwards, and 0 once the strike is over or the lunge is spent.
 */
export function lungeSpeed(
  a: Pick<ResolvedAttack, 'windup' | 'active' | 'lungeMax' | 'leadMax'>,
  elapsed: number,
  gone: number,
  sight: LungeSight,
  runSpeed: number,
): number {
  const left = (a.lungeMax ?? 0) - gone;
  if (left <= 0 || elapsed >= a.windup + a.active) return 0;
  const dt = TICK_MS / 1000;
  // This tick and those after it, up to the strike's first.
  const ticks = Math.max(1, a.windup - elapsed + 1);
  const lead = Math.max(0, sight.away) * Math.min(ticks, a.leadMax ?? 0) * dt;
  const gap = sight.ahead + lead - sight.want;
  return Math.max(0, Math.min(gap / (ticks * dt), runSpeed, left / dt));
}
