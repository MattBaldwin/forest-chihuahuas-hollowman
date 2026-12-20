import type { SimEvent } from '@fch/protocol';
import { defineSystem } from './types';

/**
 * Kill XP (#43). After hits land (`combat-hits`, GAMEPLAY 0), credits each of this tick's
 * `ENTITY_DEFEATED` to the fighter that dealt the blow, by the defeated enemy's tier, with the
 * night-outside-the-light bonus. Other XP sources (POI discovery, recruitment, camp upgrades)
 * award through the sim's progression hooks when their systems act.
 */
export const xpAwardsSystem = defineSystem({
  name: 'xp-awards',
  stage: 'GAMEPLAY',
  order: 100,
  setup: () => (ctx) => {
    const night = ctx.clock.state.phase === 'NIGHT';
    for (const event of eventsThisTick(ctx.events.peek(), ctx.tick)) {
      if (event.type !== 'ENTITY_DEFEATED' || event.sourceId === null) continue;
      ctx.progression.awardKill(event.sourceId, event.entityId, night);
    }
  },
});

/** The events emitted during `tick`, oldest first (they sit at the end of the pending list). */
function eventsThisTick(pending: readonly SimEvent[], tick: number): readonly SimEvent[] {
  let start = pending.length;
  while (start > 0 && (pending[start - 1] as SimEvent).tick === tick) start--;
  return pending.slice(start);
}
