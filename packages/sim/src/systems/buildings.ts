import { defineSystem } from './types';

/**
 * Buildings (#485): who is inside, hiding places, the held task, and the stalker's next move,
 * after the AI has perceived this tick and before channels advance. Nothing to do without any.
 */
export const buildingsSystem = defineSystem({
  name: 'buildings',
  stage: 'GAMEPLAY',
  order: 60,
  setup: () => (ctx) => {
    ctx.buildings?.update();
  },
});
