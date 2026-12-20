import { defineSystem } from './types';

/**
 * Interactions (#34): providers' upkeep (resource nodes growing back), then every channel
 * advances, breaks or completes. After combat, so a hit or an attack started this tick
 * interrupts a channel before it can complete.
 */
export const interactionSystem = defineSystem({
  name: 'interaction',
  stage: 'GAMEPLAY',
  order: 100,
  setup: () => (ctx) => {
    ctx.interactions?.update(ctx.tick);
  },
});
