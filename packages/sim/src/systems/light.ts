import { INPUT_BUTTON } from '@fch/protocol';
import { query } from 'bitecs';
import { drainLight, isLow, lightChangedEvent, switchLight } from '../light/lights';
import { defineSystem } from './types';

/**
 * Lights (#32). A player's FLASHLIGHT button switches their light on the press (holding it does
 * nothing more), then every lit light burns `drainPerSecond` of fuel; one that runs dry goes off
 * (`LIGHT_CHANGED`, reason `EMPTY`), and one that starts running low says so once (`LOW`, #380).
 * Runs after hits and before `xp-awards`, so the light queries that award reads are this tick's.
 */
export const lightSystem = defineSystem({
  name: 'light',
  stage: 'GAMEPLAY',
  order: 50,
  setup: () => (ctx) => {
    const { LightSource: L, PlayerInput, Player } = ctx.c;
    for (const eid of query(ctx.world, [L])) {
      const held =
        Player.connected[eid] === true &&
        ((PlayerInput.current[eid]?.buttons ?? 0) & INPUT_BUTTON.FLASHLIGHT) !== 0;
      if (held && !L.buttonHeld[eid] && switchLight(ctx.c, eid, undefined, ctx.tick).changed) {
        ctx.events.emit(lightChangedEvent(ctx.c, eid, 'TOGGLED', ctx.tick));
      }
      L.buttonHeld[eid] = held;
      const wasLow = isLow(ctx.c, eid);
      if (drainLight(ctx.c, eid, ctx.dt)) {
        ctx.events.emit(lightChangedEvent(ctx.c, eid, 'EMPTY', ctx.tick));
      } else if (!wasLow && isLow(ctx.c, eid)) {
        // It has just started running low (#380): its holder hears it falter.
        ctx.events.emit(lightChangedEvent(ctx.c, eid, 'LOW', ctx.tick));
      }
    }
  },
});
