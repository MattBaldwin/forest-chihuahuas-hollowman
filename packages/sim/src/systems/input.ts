import { query } from 'bitecs';
import { defineSystem } from './types';

/**
 * Feeds each player entity one input command per tick, in sequence order.
 * Commands at or below the last applied seq are dropped (duplicates from resends).
 * If no new command arrived, the previous one stays current, so a late packet
 * does not make the player stop for a tick.
 */
export const inputSystem = defineSystem({
  name: 'input',
  stage: 'INPUT',
  order: 0,
  setup: () => (ctx) => {
    const { PlayerInput } = ctx.c;
    for (const eid of query(ctx.world, [PlayerInput])) {
      const queue = ctx.inputQueues.get(eid);
      if (!queue || queue.length === 0) continue;
      const last = PlayerInput.lastSeq[eid] ?? 0;
      while (queue.length && (queue[0] as { seq: number }).seq <= last) queue.shift();
      const next = queue.shift();
      if (!next) continue;
      PlayerInput.current[eid] = next;
      PlayerInput.lastSeq[eid] = next.seq;
    }
  },
});
