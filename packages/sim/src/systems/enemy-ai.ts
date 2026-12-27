import { defineSystem } from './types';

/**
 * Enemy AI (#44): each enemy perceives (staggered), answers light, runs its state machine and
 * presses its combat buttons. Runs before combat control, which acts on those buttons this tick.
 * The rules live in `src/ai/`; this only gives them their turn.
 */
export const enemyAiSystem = defineSystem({
  name: 'enemy-ai',
  stage: 'PRE_PHYSICS',
  order: -20,
  setup: () => (ctx) => ctx.ai?.think(ctx.tick),
});

/**
 * Enemy movement (#44): steers each enemy's body along its path, at its pace as combat allows
 * (combat control has set this tick's movement modifiers). The character motor then moves the
 * capsule, so every static collider stops it.
 */
export const enemyMovementSystem = defineSystem({
  name: 'enemy-movement',
  stage: 'PRE_PHYSICS',
  order: 5,
  setup: () => (ctx) => ctx.ai?.move(ctx.tick),
});
