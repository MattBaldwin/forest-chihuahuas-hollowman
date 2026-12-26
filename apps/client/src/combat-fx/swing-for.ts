import { movesetMove, MovesetType, type ContentRegistry } from '@fch/content';

/**
 * The swing content names for an announced attack (#310): `move` is `ATTACK_STARTED`'s
 * `<moveset id>:<kind>`, `step` its place in the light chain; `flat`: swung level at head height (#333). Undefined when the event names no
 * move, or the move names no swing: the caller then plays the default clip.
 */
export function swingFor(
  content: ContentRegistry,
  move: string | undefined,
  step: number,
): { motion: string; flat: boolean } | undefined {
  if (move === undefined) return undefined;
  const at = move.lastIndexOf(':');
  const kind = move.slice(at + 1);
  const def = content.get(MovesetType, move.slice(0, at));
  if (!def || (kind !== 'LIGHT' && kind !== 'HEAVY')) return undefined;
  const { motion, flat } = movesetMove(def, kind, step);
  return motion === undefined ? undefined : { motion, flat };
}
