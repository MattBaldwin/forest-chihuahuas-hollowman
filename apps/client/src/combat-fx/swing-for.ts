import {
  movesetMove,
  MovesetType,
  type BlowStrength,
  type ContentRegistry,
  type Strikes,
} from '@fch/content';
import { TICK_MS } from '@fch/protocol';
import type { Strike } from '../characters/swing-layer';

/** What of `ATTACK_STARTED` says how its strike goes. */
export interface Announced {
  move?: string | undefined;
  step?: number | undefined;
  activeMs: number;
  reach?: number | undefined;
}

function find(content: ContentRegistry, move: string | undefined, step: number) {
  if (move === undefined) return undefined;
  const at = move.lastIndexOf(':');
  const kind = move.slice(at + 1);
  const def = content.get(MovesetType, move.slice(0, at));
  if (!def || (kind !== 'LIGHT' && kind !== 'HEAVY')) return undefined;
  return { def, kind, move: movesetMove(def, kind, step) };
}

/**
 * The swing content names for an announced attack (#310): `move` is `ATTACK_STARTED`'s
 * `<moveset id>:<kind>`, `step` its place in the light chain; `flat`: swung level at head height
 * (#333). Undefined when the event names no move, or the move names no swing: the caller then plays
 * the default clip.
 */
export function swingFor(
  content: ContentRegistry,
  move: string | undefined,
  step: number,
): { motion: string; flat: boolean } | undefined {
  const found = find(content, move, step)?.move;
  return found?.motion === undefined ? undefined : { motion: found.motion, flat: found.flat };
}

/** Whether an announced attack can take a part off whoever it hits (#310): a bare hand's can not. */
export function seversWith(content: ContentRegistry, move: string | undefined): boolean {
  return find(content, move, 0)?.def.severs ?? true;
}

/** What an announced attack sounds like where it lands (#487); `strikes` absent: no weapon of its own. */
export interface BlowKind {
  strikes: Strikes | undefined;
  strength: Exclude<BlowStrength, 'kill'>;
}

export function blowFor(
  content: ContentRegistry,
  move: string | undefined,
  step = 0,
): BlowKind | undefined {
  const found = find(content, move, step);
  if (!found) return undefined;
  const { def, kind } = found;
  const last = def.chain.length > 0 && step === def.chain.length;
  return {
    strikes: def.strikes,
    strength: kind === 'HEAVY' ? 'heavy' : last ? 'chain' : 'light',
  };
}

/**
 * The strike of someone else's announced attack, as the sim sweeps it (#310), so that it is drawn
 * onto what it is about to hit. Undefined when the event does not say how far it reaches.
 */
export function strikeFor(content: ContentRegistry, e: Announced): Strike | undefined {
  const found = e.reach === undefined ? undefined : find(content, e.move, e.step ?? 0);
  if (!found) return undefined;
  return {
    active: Math.max(1, Math.round(e.activeMs / TICK_MS)),
    arc: (found.move.arcDegrees * Math.PI) / 180,
    sweep: found.move.sweep === 'RIGHT_TO_LEFT' ? -1 : 1,
    reach: e.reach!,
    hitRadius: found.def.hitRadius,
  };
}
