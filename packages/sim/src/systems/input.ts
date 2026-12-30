import { SERVER_TICK_HZ, type InputCommand } from '@fch/protocol';
import { query } from 'bitecs';
import { defineSystem } from './types';

/**
 * Queued commands beyond this are skipped, so a burst of inputs (a slow frame, a stall, a
 * reconnect) cannot leave a player permanently that many ticks behind: the sim applies one
 * command per tick and a client sends one per tick, so a backlog would otherwise never drain.
 * Four ticks (200 ms) absorbs normal network and frame-timing jitter.
 */
export const MAX_INPUT_BACKLOG = 4;

/**
 * Commands that never stopped waiting in this many ticks are not there for the jitter: it would have
 * used them. The client hears how many (`INPUTS_WAITING`, #460) and lets as many ticks go by.
 */
export const WAITING_WINDOW = SERVER_TICK_HZ;
/** Ticks until the client can have done so; what waits meanwhile is not counted again. */
export const WAITING_HEARD = 2 * SERVER_TICK_HZ;

/**
 * Feeds each player entity one input command per tick, in sequence order.
 * Commands at or below the last applied seq are dropped (duplicates from resends).
 * If no new command arrived, the previous one stays current, so a late packet
 * does not make the player stop for a tick. When more than `MAX_INPUT_BACKLOG`
 * commands are waiting, the oldest are skipped; their buttons carry into the
 * command applied next so presses (jump, attack, interact) are not lost.
 */
export const inputSystem = defineSystem({
  name: 'input',
  stage: 'INPUT',
  order: 0,
  setup: () => {
    /** Per player: the fewest left waiting in the window so far, and its ticks (below 0: not yet). */
    const windows = new Map<number, { least: number; ticks: number }>();
    return (ctx) => {
      const { Player, PlayerInput } = ctx.c;
      for (const eid of query(ctx.world, [PlayerInput])) {
        const queue = ctx.inputQueues.get(eid);
        if (!queue || queue.length === 0) {
          windows.delete(eid);
          continue;
        }
        const last = PlayerInput.lastSeq[eid] ?? 0;
        while (queue.length && (queue[0] as InputCommand).seq <= last) queue.shift();
        let carried = 0;
        while (queue.length > MAX_INPUT_BACKLOG) carried |= (queue.shift() as InputCommand).buttons;
        const next = queue.shift();
        if (!next) continue;
        PlayerInput.current[eid] = carried ? { ...next, buttons: next.buttons | carried } : next;
        PlayerInput.lastSeq[eid] = next.seq;
        // Ran out in this tick or an earlier one: nothing is spare.
        if (queue.length === 0) {
          windows.delete(eid);
          continue;
        }
        const window = windows.get(eid) ?? { least: Infinity, ticks: 0 };
        windows.set(eid, window);
        if (++window.ticks <= 0) continue;
        window.least = Math.min(window.least, queue.length);
        if (window.ticks < WAITING_WINDOW) continue;
        const audience = Player.playerId[eid];
        ctx.events.emit({
          type: 'INPUTS_WAITING',
          tick: ctx.tick,
          entityId: eid,
          ticks: window.least,
          ...(audience === undefined ? {} : { audience }),
        });
        window.least = Infinity;
        window.ticks = -WAITING_HEARD;
      }
    };
  },
});
