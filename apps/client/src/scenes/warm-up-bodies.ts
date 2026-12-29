import { soloBots } from '../net/solo-bots';
import { wantsSparring } from '../net/sparring';

/**
 * Whether the warm-up draws the stand-in bodies (players' bodies as drawn and faded, #40), whose
 * programs are a third of the look trial's (#315). Always but in a single-player look trial with
 * nobody else in it: there no other body joins, falls or is cut (#261). Bots (`?bots=`) and the
 * sparring ground (`?spar=`) put other bodies into single player, and without the stand-ins their
 * programs linked during the first fight instead (#353).
 */
export function warmUpStandIns(
  warmUp: boolean,
  trial: boolean,
  singlePlayer: boolean,
  search: string,
): boolean {
  if (!warmUp) return false;
  if (!(trial && singlePlayer)) return true;
  return soloBots(search) > 0 || wantsSparring(search);
}
