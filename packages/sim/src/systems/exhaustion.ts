import { query } from 'bitecs';
import { defineSystem } from './types';

/**
 * Tells each player when they become too tired to act, and when they recover (#337,
 * `EXHAUSTION_CHANGED`, private). Late, after everything that spends or refills stamina this tick
 * (combat control, movement, hits), so it reports where the tick ended. It only reads.
 */
export const exhaustionSystem = defineSystem({
  name: 'exhaustion',
  stage: 'LATE',
  order: 90,
  setup: () => {
    // What each player was last told. A player not in it was told nothing: not tired.
    const told = new Map<number, boolean>();
    return (ctx) => {
      const { Player, Stamina } = ctx.c;
      const seen = new Set<number>();
      for (const eid of query(ctx.world, [Player, Stamina])) {
        seen.add(eid);
        const exhausted = Stamina.exhausted[eid] === true;
        if ((told.get(eid) ?? false) === exhausted) continue;
        told.set(eid, exhausted);
        const audience = Player.playerId[eid];
        ctx.events.emit({
          type: 'EXHAUSTION_CHANGED',
          tick: ctx.tick,
          entityId: eid,
          exhausted,
          ...(audience !== undefined ? { audience } : {}),
        });
      }
      for (const eid of told.keys()) if (!seen.has(eid)) told.delete(eid);
    };
  },
});
