import { defineSystem } from './types';

/**
 * Downed, revive, death and respawn (#42): after combat has dealt this tick's blows, players who
 * reached 0 health go down; bleed-outs, team wipes and packs opening at dawn follow. Revives
 * complete in the interaction system, which runs after.
 */
export const downedSystem = defineSystem({
  name: 'downed',
  stage: 'GAMEPLAY',
  order: 20,
  setup: () => (ctx) => {
    const downed = ctx.downed;
    if (!downed) return;
    downed.update(
      ctx.tick,
      ctx.events.peek().filter((e) => e.tick === ctx.tick),
    );
  },
});
