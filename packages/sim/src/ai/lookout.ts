/**
 * The lookout (#465): a following crew member now and then turns its look (not its path) to one
 * side, behind, then the other, so its sight covers what its owner's back hides. One member of an
 * owner's crew at a time does a whole round of turns, then the next, by the tick: no randomness,
 * the same for every seed. Its sight cone goes with the look; walls and trunks still hide.
 */

/** How the lookout turns (`crew.inWorld.lookout` in the session preset). */
export interface LookoutRules {
  /** The turns of one round, degrees from its facing: positive to its left. */
  readonly turnsDegrees: readonly number[];
  /** How long each turn is held, seconds. */
  readonly holdSeconds: number;
}

/** Ticks one turn is held: at least one. */
export function holdTicks(rules: LookoutRules, hz: number): number {
  return Math.max(1, Math.round(rules.holdSeconds * hz));
}

/**
 * The look of member `index` of `count` lookouts at `tick`, radians added to its facing (0: it
 * looks where it faces). A turn starts on a multiple of the hold: `starts` says whether `tick` is
 * one, for telling the client once.
 */
export function lookAt(
  rules: LookoutRules,
  hz: number,
  tick: number,
  index: number,
  count: number,
): { look: number; starts: boolean } {
  const turns = rules.turnsDegrees.length;
  if (count <= 0 || turns === 0) return { look: 0, starts: false };
  const hold = holdTicks(rules, hz);
  const step = Math.floor(tick / hold);
  if (Math.floor(step / turns) % count !== index) return { look: 0, starts: false };
  return {
    look: ((rules.turnsDegrees[step % turns] as number) * Math.PI) / 180,
    starts: tick % hold === 0,
  };
}
