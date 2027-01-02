import type { AiView, Brain } from './brain';
import type { Candidate } from './perception';
import { outOfLight } from './rush';

/*
 * The night hunts whoever is out in the dark (#482). The owner: "when the player steps out of the
 * firelight then the monsters should rush at the player and it should feel frenetic and scary".
 * Tonight's wave is called to the camp (#51), and within its `rushOutOfLight` of somebody out of the
 * light it rushes them (`rush.ts`). Further off nobody looked for them, so deep in the woods was
 * safer than beside the fire. Now each member of the wave with no foe of its own goes after a
 * player out of the light, wherever they are, as sure of where they are as if it saw them, running
 * (`chase`, round the fire's light). Within its reach the usual staged rush begins (hush, scream,
 * the lead runs). Shared out between players, fewest first, then the nearest. Only players are
 * hunted: a dog out in the dark while its owner sits in the light is no quarry. Its home goes with
 * its quarry, so its leash does. With nobody out of the light it goes back to the camp.
 */

/** Whether `b` is one of tonight's wave, the kind that rushes out of the dark. */
function hunts(b: Brain): boolean {
  return (
    b.summoned &&
    !!b.campHome &&
    !b.leaving &&
    !b.follow &&
    b.def.ai.rushOutOfLight > 0 &&
    b.def.ai.temperament === 'HUNTER'
  );
}

/** Whom it is after (running at them or striking), or null. */
function after(b: Brain): number | null {
  return b.target !== null && (b.state === 'CHASE' || b.state === 'ATTACK') ? b.target : null;
}

/**
 * Once a tick, before `rushOutOfTheLight`: sends the wave's free members after players out of the
 * light (`chase`), and calls them back to camp once nobody is (`patrol`).
 */
export function huntOutOfTheLight(
  brains: Iterable<Brain>,
  v: AiView,
  fighters: readonly Candidate[],
  mayStrike: (b: Brain, eid: number) => boolean,
  alert: number,
  chase: (b: Brain, target: number) => void,
  patrol: (b: Brain) => void,
): void {
  const all = [...brains].filter(hunts).sort((a, b) => a.eid - b.eid);
  if (all.length === 0) return;
  const players = fighters.filter((f) => v.looks(f.eid) !== null);
  const quarry = (b: Brain) => players.filter((f) => mayStrike(b, f.eid) && outOfLight(b, v, f));
  /** How many of the wave are after each player out of the light. */
  const count = new Map<number, number>();
  /** Each hunter's quarry this tick. */
  const on = new Map<Brain, Candidate>();
  // Those after a player out of the light already keep to them.
  for (const b of all) {
    const eid = b.rushOn?.eid ?? after(b);
    const q = eid === null ? undefined : quarry(b).find((f) => f.eid === eid);
    if (!q) continue;
    on.set(b, q);
    count.set(q.eid, (count.get(q.eid) ?? 0) + 1);
  }
  for (const b of all) {
    if (on.has(b)) continue;
    // After someone else (somebody in the light, a dog) of its own accord: that fight goes on.
    if (after(b) !== null && (b.hunting ?? null) === null) continue;
    const me = v.position(b.eid);
    if (!me) continue;
    let best: Candidate | null = null;
    let bestKey = Infinity;
    for (const f of quarry(b)) {
      // Fewest after them first (metres count for less than one more of the wave), then the nearest.
      const key = (count.get(f.eid) ?? 0) * 1e6 + Math.hypot(f.x - me.x, f.z - me.z);
      if (key < bestKey) {
        best = f;
        bestKey = key;
      }
    }
    if (!best) {
      if ((b.hunting ?? null) !== null) {
        // Nobody out in the dark any more: back to the camp.
        b.hunting = null;
        b.home = { ...b.campHome! };
        b.returning = true;
        if (after(b) === null) patrol(b);
      }
      continue;
    }
    on.set(b, best);
    count.set(best.eid, (count.get(best.eid) ?? 0) + 1);
  }
  for (const [b, q] of on) {
    b.hunting = q.eid;
    b.home = { x: q.x, z: q.z };
    const going = after(b) === q.eid;
    // Within its reach of them, not yet after them: the staged rush sets it off
    // (`rushOutOfTheLight`: the hush, the lead), not the hunt.
    const me = v.position(b.eid);
    if (!going && me && Math.hypot(q.x - me.x, q.z - me.z) <= b.def.ai.rushOutOfLight) continue;
    b.awareness.set(q.eid, Math.max(b.awareness.get(q.eid) ?? 0, alert));
    b.seenAt = v.tick;
    b.lastKnown = { x: q.x, z: q.z };
    b.lastKnownAt = v.tick;
    if (!going) chase(b, q.eid);
  }
}
