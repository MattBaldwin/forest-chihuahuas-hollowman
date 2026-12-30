import type { InputCommand } from '@fch/protocol';
import { query } from 'bitecs';
import { Arrivals } from './input-arrivals';
import { defineSystem } from './types';

/**
 * Queued commands beyond this are skipped, so a burst of inputs (a slow frame, a stall, a
 * reconnect) cannot leave a player permanently that many ticks behind: the sim applies one
 * command per tick and a client sends one per tick, so a backlog would otherwise never drain.
 * Four ticks (200 ms) absorbs normal network and frame-timing jitter.
 */
export const MAX_INPUT_BACKLOG = 4;

/**
 * How many of the waiting commands to skip: down to `MAX_INPUT_BACKLOG`, but only as far as the
 * buttons carried over still show every press. Two quick taps with the release between them skipped
 * would be one long hold, and the second did nothing (#310). `held`: the buttons applied last.
 */
function skippable(queue: readonly InputCommand[], held: number): number {
  const most = queue.length - MAX_INPUT_BACKLOG;
  let skip = 0;
  let seen = held;
  let carried = 0;
  for (let i = 0; i <= most; i++) {
    const { buttons } = queue[i] as InputCommand;
    // Down before, let go, and down again.
    if (buttons & ~held & seen) break;
    seen |= buttons;
    carried |= buttons;
    held = buttons;
    // What this one would carry must not cover a press in the one after it.
    if (((queue[i + 1]?.buttons ?? 0) & ~buttons & carried) === 0) skip = i;
  }
  return skip;
}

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
    /** Per player: how their commands come, to tell when some wait for nothing (#460). */
    const arrivals = new Map<number, Arrivals>();
    return (ctx) => {
      const { Player, PlayerInput } = ctx.c;
      for (const eid of query(ctx.world, [PlayerInput])) {
        const queue = ctx.inputQueues.get(eid);
        if (!queue) {
          arrivals.delete(eid); // yet to send any, or away
          continue;
        }
        let came = arrivals.get(eid);
        if (!came) arrivals.set(eid, (came = new Arrivals()));
        const last = PlayerInput.lastSeq[eid] ?? 0;
        if (queue.length === 0) {
          came.ranOut(last);
          continue;
        }
        while (queue.length && (queue[0] as InputCommand).seq <= last) queue.shift();
        const skip = skippable(queue, PlayerInput.current[eid]?.buttons ?? 0);
        let carried = 0;
        for (let i = 0; i < skip; i++) carried |= (queue.shift() as InputCommand).buttons;
        const next = queue.shift();
        if (!next) continue;
        PlayerInput.current[eid] = carried ? { ...next, buttons: next.buttons | carried } : next;
        PlayerInput.lastSeq[eid] = next.seq;
        const ticks = came.took(queue.at(-1)?.seq ?? next.seq, queue.length);
        if (ticks === 0) continue;
        const audience = Player.playerId[eid];
        ctx.events.emit({
          type: 'INPUTS_WAITING',
          tick: ctx.tick,
          entityId: eid,
          ticks,
          ...(audience === undefined ? {} : { audience }),
        });
      }
    };
  },
});
