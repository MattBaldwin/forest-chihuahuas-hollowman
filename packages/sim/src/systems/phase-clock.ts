import { TICK_MS } from '@fch/protocol';
import { defineSystem } from './types';

/**
 * The day/night clock (#29). Runs first in every tick, so every later system in the same tick
 * sees the phase that tick belongs to. Emits `PHASE_CHANGED` for each phase that began.
 */
export const phaseClockSystem = defineSystem({
  name: 'phase-clock',
  stage: 'INPUT',
  order: -100,
  setup: () => (ctx) => {
    for (const event of ctx.clock.advance(ctx.tick * TICK_MS, ctx.tick)) ctx.events.emit(event);
  },
});
