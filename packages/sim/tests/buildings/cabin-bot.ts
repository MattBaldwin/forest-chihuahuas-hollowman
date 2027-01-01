import type { SimEvent } from '@fch/protocol';
import { hideId, SECOND, walkInput, yawTo, type Arena, type Input } from './cabin-arena';

/*
 * A scripted player for the cabin (#485): fetch the task's items, set them, crank, hide when the
 * stalker comes close and come out when it has gone, then open the chest and walk out. It plays
 * the way a careful player would, to measure the rhythm, not to find the best line.
 */

interface P {
  x: number;
  z: number;
}

export interface BotResult {
  /** Whether it finished the task and opened the chest, then walked out. */
  finished: boolean;
  /** Seconds from first stepping in to walking out (or the end). */
  insideSeconds: number;
  caught: number;
  hides: number;
  log: string[];
}

const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z);

/** How a player plays. */
export interface BotStyle {
  /** The stalker counts as a threat this near, metres. */
  threat: number;
  /** Whether a NEAR warning alone sends them to hide. */
  hideOnNear: boolean;
  /** Seconds between deciding to hide and setting off. */
  hideDelay: number;
  /** Out of hiding once it has been away (or this far, metres) this long, seconds. */
  clearSeconds: number;
  clearDistance: number;
  /** The share of hides they come out this many seconds too early. */
  earlyShare: number;
  earlyBy: number;
  /**
   * Peeks once per hide, at a moment drawn from these seconds `[min, max]`, for a time drawn from
   * `peekFor` `[min, max]` (null: never).
   */
  peekAfter: [number, number] | null;
  peekFor: [number, number];
  /** Runs everywhere. */
  sprint: boolean;
}

/** Hides on the warning, keeps still, comes out once it has been gone a while. */
export const CAREFUL: BotStyle = {
  threat: 9,
  hideOnNear: true,
  hideDelay: 0,
  clearSeconds: 4,
  clearDistance: 11,
  earlyShare: 0,
  earlyBy: 0,
  peekAfter: null,
  peekFor: [0, 0],
  sprint: false,
};
/** Peeks once per hide, hides a second after the warning, one time in three comes out 3 s early. */
export const HUMAN: BotStyle = {
  ...CAREFUL,
  hideDelay: 1,
  earlyShare: 1 / 3,
  earlyBy: 3,
  peekAfter: [1, 8],
  // How long a person looks is a guess, not a measurement: from a glance to a good look (#485).
  // Under the lean time it costs a scare; over it, they are caught if it stands there.
  peekFor: [0.8, 3],
};
/** Runs everywhere, hides late, comes out at once, and peeks for a good look. */
export const HASTY: BotStyle = {
  threat: 6,
  hideOnNear: true,
  hideDelay: 1.5,
  clearSeconds: 1,
  clearDistance: 10,
  earlyShare: 0,
  earlyBy: 0,
  peekAfter: [1, 6],
  peekFor: [2, 2],
  sprint: true,
};

export function runBot(
  arena: Arena,
  id = 'p',
  maxSeconds = 360,
  style: BotStyle = CAREFUL,
  seed = 1,
): BotResult {
  const { sim, def } = arena;
  // The player's own whims, seeded (never the sim's RNG).
  let r32 = (seed * 2654435761) >>> 0 || 1;
  const whim = () => {
    r32 ^= r32 << 13;
    r32 ^= r32 >>> 17;
    r32 ^= r32 << 5;
    r32 >>>= 0;
    return r32 / 4294967296;
  };
  let hiddenTick = 0;
  let peeked = false;
  let earlyThisHide = false;
  let peekAt = 0;
  let peekFor = 0;
  let wasHidden = false;
  let threatSince: number | null = null;
  const eid = arena.eid(id);
  const log: string[] = [];
  const t0 = sim.tick;
  const stamp = () => `${((sim.tick - t0) / SECOND).toFixed(1).padStart(5)}s`;
  const say = (line: string) => log.push(`${stamp()}  ${line}`);
  let seen = 0;
  let caught = 0;
  let hides = 0;
  let enteredTick: number | null = null;
  let leftTick: number | null = null;
  let opened = false;
  let route: P[] = [];
  let routeTo: P | null = null;
  let clearSince: number | null = null;
  let hiddenSpot: number | null = null;
  const stalkerAt = (): P | null => {
    const s = sim.building(0)?.stalkerEid;
    if (s === null || s === undefined) return null;
    const t = sim.snapshot().entities[s]?.transform;
    return t ? { x: t.x, z: t.z } : null;
  };
  const threat = (): boolean => {
    const v = sim.building(0);
    if (!v || !['ROAM', 'SEARCH', 'CHASE', 'LEAN'].includes(v.stalker)) return false;
    const s = stalkerAt();
    if (!s) return false;
    const me = arena.at(id);
    return (
      dist(s, me) < style.threat ||
      (style.hideOnNear && sim.tick - nearTick < 3 * SECOND) ||
      (arena.roomAt(s) !== null && arena.roomAt(s) === arena.roomAt(me))
    );
  };
  /** Walk along a route to `to`; true once there. */
  const goTo = (to: P, near = 0.4, sprint = false): Input | true => {
    const me = arena.at(id);
    if (!routeTo || dist(routeTo, to) > 0.05) {
      route = arena.route(me, to);
      routeTo = to;
    }
    while (route.length > 0 && dist(me, route[0] as P) < (route.length === 1 ? near : 0.35))
      route.shift();
    if (route.length === 0) {
      routeTo = null;
      return true;
    }
    return walkInput(me, route[0] as P, sprint);
  };
  const channel = () => sim.getInteraction(id);
  const itemAt = (w: number): P | null => {
    const t = sim.snapshot().entities[w]?.transform;
    return t ? { x: t.x, z: t.z } : null;
  };
  /** The nearest free hiding place (index), by route length. */
  const nearestHide = (): number => {
    const me = arena.at(id);
    let best = 0;
    let bestD = Number.POSITIVE_INFINITY;
    def.hides.forEach((h, i) => {
      const p = arena.world(h);
      const path = arena.route(me, p);
      let d = 0;
      let from = me;
      for (const q of path) {
        d += dist(from, q);
        from = q;
      }
      // Not towards it.
      const s = stalkerAt();
      if (s && dist(s, p) < 2.5) d += 50;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  };
  let wantHide: number | null = null;
  let nearTick = Number.NEGATIVE_INFINITY;
  let fleeing = false;

  for (let i = 0; i < maxSeconds * SECOND; i++) {
    for (; seen < arena.events.length; seen++) {
      const e = arena.events[seen] as SimEvent;
      switch (e.type) {
        case 'BUILDING_CHANGED':
          say(
            `cabin ${e.state.toLowerCase()}, it is ${e.stalker.toLowerCase()}; set ${e.task.placed}/${e.task.placeCount}, cranked ${Math.floor(e.task.held)}/${e.task.holdSeconds} s`,
          );
          break;
        case 'STALKER_WARNING':
          if (e.level === 'NEAR') nearTick = sim.tick;
          if (e.entityId !== undefined)
            say(
              `WARNING ${e.level} (it is ${Math.round(dist({ x: e.x, z: e.z }, arena.at(id)))} m away)`,
            );
          break;
        case 'BUILDING_ENTERED':
          if (e.entityId === eid) {
            say(e.inside ? 'steps in' : 'steps out');
            if (e.inside && enteredTick === null) enteredTick = sim.tick;
            if (!e.inside && opened) leftTick = sim.tick;
          }
          break;
        case 'HIDE_CHANGED':
          if (e.entityId === eid)
            say(
              e.spotId === null
                ? 'comes out of hiding'
                : `hides (${def.hides[e.spotId]?.form.toLowerCase()} in the ${def.hides[e.spotId]?.room})${e.peeking ? ', peeking' : ''}`,
            );
          break;
        case 'PLAYER_CAUGHT':
          if (e.entityId === eid) {
            caught++;
            say('CAUGHT');
          }
          break;
        case 'BUILDING_CHEST_OPENED':
          say(
            `opens the chest: ${e.items.map((x) => `${x.count}× ${x.itemId.replace('item.', '')}`).join(', ') || 'nothing'}`,
          );
          break;
        case 'STALKER_LINGER':
          say(
            `it stands at the ${def.hides[e.spotId]?.form.toLowerCase()} in the ${def.hides[e.spotId]?.room} for ${e.seconds.toFixed(1)} s`,
          );
          break;
        case 'BUILDING_TASK_STAGE':
          say(`clunk: a light comes on (${e.stage}/${e.stages})`);
          break;
        case 'INVENTORY_CHANGED':
          break;
        default:
          break;
      }
    }
    if (leftTick !== null) break;
    const v = sim.building(0);
    if (!v) break;
    const hidden = sim.hiding(eid).hidden;
    let input: Input = {};
    if (hidden) {
      // Stay still (perhaps one peek); come out once it has gone or kept away long enough.
      if (!wasHidden) {
        wasHidden = true;
        hiddenTick = sim.tick;
        peeked = false;
        earlyThisHide = whim() < style.earlyShare;
        peekAt = style.peekAfter
          ? style.peekAfter[0] + whim() * (style.peekAfter[1] - style.peekAfter[0])
          : 0;
        peekFor = style.peekFor[0] + whim() * (style.peekFor[1] - style.peekFor[0]);
      }
      const since = (sim.tick - hiddenTick) / SECOND;
      if (style.peekAfter !== null && !peeked && since >= peekAt) {
        if (!sim.hiding(eid).peeking) sim.handleIntent(id, { type: 'HIDE_PEEK', peek: true });
        if (since >= peekAt + peekFor) {
          sim.handleIntent(id, { type: 'HIDE_PEEK', peek: false });
          peeked = true;
        }
      }
      const clearFor = Math.max(0, style.clearSeconds - (earlyThisHide ? style.earlyBy : 0));
      const s = stalkerAt();
      const clear =
        !s ||
        v.stalker === 'AWAY' ||
        v.stalker === 'LEAVE' ||
        dist(s, arena.at(id)) > style.clearDistance;
      if (clear) clearSince ??= sim.tick;
      else clearSince = null;
      if (clearSince !== null && sim.tick - clearSince >= clearFor * SECOND) {
        sim.handleIntent(id, { type: 'HIDE_LEAVE' });
        hiddenSpot = null;
        clearSince = null;
      }
      arena.step({ [id]: {} });
      continue;
    }
    wasHidden = false;
    // Getting into a hiding place: keep still until in.
    if (channel()?.target.kind === 'HIDING_SPOT') {
      arena.step({ [id]: {} });
      continue;
    }
    if (threat() && enteredTick !== null && leftTick === null && wantHide === null) {
      threatSince ??= sim.tick;
      if (sim.tick - threatSince >= style.hideDelay * SECOND) {
        if (channel()) sim.handleIntent(id, { type: 'CANCEL_INTERACTION' });
        wantHide = nearestHide();
        threatSince = null;
      }
    } else if (!threat()) threatSince = null;
    if (wantHide !== null) {
      const spot = arena.world(def.hides[wantHide] as P);
      const chasing = v.stalker === 'CHASE';
      const there = goTo(spot, 0.9, chasing || fleeing || style.sprint);
      if (there === true) {
        const r = arena.begin(id, 'HIDING_SPOT', hideId(0, wantHide));
        if (r.ok) {
          hides++;
          hiddenSpot = wantHide;
          wantHide = null;
          fleeing = false;
        } else if (r.reason === 'SEEN' || r.reason === 'IN_USE') {
          // Seen going in: make for another one.
          const s = stalkerAt();
          const others = def.hides
            .map((h, k) => ({ k, d: s ? dist(arena.world(h), s) : 0 }))
            .filter(({ k }) => k !== wantHide)
            .sort((a, b) => b.d - a.d);
          wantHide = others[0]?.k ?? null;
          fleeing = true;
        }
        input = { yaw: yawTo(arena.at(id), spot) };
      } else input = there;
      if (hiddenSpot !== null) {
        wantHide = null;
        fleeing = false;
      }
      arena.step({ [id]: input });
      continue;
    }
    if (channel()) {
      arena.step({ [id]: {} });
      continue;
    }
    const inv = sim.getInventory(id);
    const carried = (inv?.slots ?? [])
      .filter((s) => s?.itemId === 'item.flashlight-battery')
      .reduce((n, s) => n + (s?.count ?? 0), 0);
    const socket = arena.world(def.socket);
    const need = v.task.placeCount - v.task.placed;
    if (v.state !== 'DONE' && carried < need && v.items.length > 0) {
      // Fetch the nearest item.
      const me = arena.at(id);
      const items = v.items
        .map((w) => ({ w, p: itemAt(w) }))
        .filter((x): x is { w: number; p: P } => x.p !== null)
        .sort((a, b) => dist(a.p, me) - dist(b.p, me));
      const it = items[0];
      if (it) {
        const there = goTo(it.p, 0.9, style.sprint);
        if (there === true) {
          const r = arena.begin(id, 'WORLD_ITEM', it.w);
          if (r.ok) say('picks up a battery');
          input = { yaw: yawTo(me, it.p) };
        } else input = there;
      }
    } else if (v.state !== 'DONE') {
      const there = goTo(socket, 1.0, style.sprint);
      if (there === true) {
        const r = arena.begin(id, 'TASK_SOCKET', 0);
        if (r.ok && need > 0) say('sets a battery');
        else if (r.ok && i % (4 * SECOND) === 0) say('cranks');
        input = { yaw: yawTo(arena.at(id), socket) };
      } else input = there;
    } else if (!opened) {
      const chest = arena.world(def.chest);
      const there = goTo(chest, 1.0, style.sprint);
      if (there === true) {
        const r = arena.begin(id, 'BUILDING_CHEST', 0);
        if (r.ok) opened = true;
        input = { yaw: yawTo(arena.at(id), chest) };
      } else input = there;
    } else {
      const out = arena.world(def.outside);
      const there = goTo(out, 0.6, style.sprint);
      input = there === true ? {} : there;
    }
    arena.step({ [id]: input });
  }
  const end = leftTick ?? sim.tick;
  return {
    finished: opened && leftTick !== null,
    insideSeconds: enteredTick === null ? 0 : (end - enteredTick) / SECOND,
    caught,
    hides,
    log,
  };
}
