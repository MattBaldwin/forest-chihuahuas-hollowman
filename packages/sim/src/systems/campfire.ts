import { defineSystem } from './types';

/**
 * The camp fire (#52): after the light system burnt this tick's fuel (and put the fire out if it
 * ran dry), size its light to what is left, and tell clients (`CAMPFIRE`). Nothing to do in a game
 * without a simulated fire.
 */
export const campfireSystem = defineSystem({
  name: 'campfire',
  stage: 'GAMEPLAY',
  order: 55,
  setup: () => (ctx) => {
    ctx.campfire?.update();
  },
});
