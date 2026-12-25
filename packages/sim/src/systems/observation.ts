import { defineSystem } from './types';

/**
 * Observation (#45): which players observe each observable entity this tick. Runs after input
 * (a player who turns this tick holds a stalker this tick) and before the enemy AI, which reads it.
 * The rules live in `src/observation/`; this only gives them their turn.
 */
export const observationSystem = defineSystem({
  name: 'observation',
  stage: 'PRE_PHYSICS',
  order: -30,
  setup: () => (ctx) => ctx.observation?.update(),
});
