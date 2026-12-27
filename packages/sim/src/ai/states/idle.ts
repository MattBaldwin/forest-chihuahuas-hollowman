import { goTo, noticed, type AiState } from '../brain';
import { besieges } from '../firelight';

/** The share of its usual pause one called to camp by the night stands still for. */
const RESTLESS = 0.4;

/** Stands and looks about for a while, then patrols (if it has a patrol). */
export const idle: AiState = {
  name: 'IDLE',
  enter(b, v) {
    goTo(b, null, 'STOP');
    const [lo, hi] = v.config.idleSeconds;
    const pause = lo + v.rng.next() * (hi - lo);
    // One the night has called is restless (#51).
    b.until = v.tick + v.ticks(b.summoned ? pause * RESTLESS : pause);
  },
  tick(b, v) {
    // Sent away, it does not stand about (#394).
    if (b.leaving) return 'PATROL';
    const next = noticed(b, v);
    if (next) return next;
    // Laying siege to a burning camp fire it never stands about (#51).
    if (besieges(b, v)) return 'PATROL';
    if (v.tick >= b.until && (b.def.ai.patrolRadius > 0 || b.summoned)) return 'PATROL';
    return undefined;
  },
};
