import { defineSystem } from './types';

/**
 * Mark (#51): after the AI has decided this tick, see who went for whom and who gave up, and who
 * walked into a hostile place. Nothing to do in a game without Mark.
 */
export const markSystem = defineSystem({
  name: 'mark',
  stage: 'GAMEPLAY',
  order: 56,
  setup: () => (ctx) => {
    ctx.mark?.update();
  },
});
