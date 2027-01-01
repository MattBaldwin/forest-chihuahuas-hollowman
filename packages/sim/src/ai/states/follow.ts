import { goTo, withinLeash, type AiState, type AiView, type Brain } from '../brain';

/**
 * A crew member (#465) keeps beside its leader: at its own place round them (`placeBy`). Away from
 * it, it walks there, and runs once further than `follow.runBeyond` from its leader. While its
 * leader moves it keeps their pace at its place: their speed, and a little more the further it is
 * from its place, so it closes in without running past it (it runs when their speed is above its
 * walk). At its place (near enough, and within `follow.radius` of them) with its leader still, it
 * stands and watches what its leader watches. A foe its role takes on (`crewTarget`) it goes for.
 */
export const follow: AiState = {
  name: 'FOLLOW',
  enter(b) {
    b.target = null;
    b.speedCap = undefined;
    b.crewFight = undefined;
    goTo(b, null, 'STOP');
  },
  tick(b, v) {
    b.speedCap = undefined;
    const f = b.follow;
    const lead = b.leader === null ? null : v.position(b.leader);
    const me = v.position(b.eid);
    if (!f || !lead || !me) {
      goTo(b, null, 'STOP');
      return undefined;
    }
    const foe = crewTarget(b, v);
    if (foe !== null) {
      b.face = null;
      b.target = foe;
      return 'CHASE';
    }
    // Told to keep to a place (#465: held, or guarding the camp): it goes there and stands, facing
    // the nearest foe it knows of.
    const anchor = b.order?.anchor ?? null;
    if (anchor) {
      const near = nearFoe(b, v, me);
      b.face = near ? { x: near.x, z: near.z } : null;
      const gap = Math.hypot(anchor.x - me.x, anchor.z - me.z);
      if (gap <= v.config.arriveDistance) goTo(b, null, 'STOP');
      else goTo(b, anchor, gap > f.runBeyond ? 'RUN' : 'WALK');
      return undefined;
    }
    // At night in the light with its owner (#482): near the edge it stands between them and the
    // nearest one out in the dark, facing it, growling, shifting about.
    if (edgeWatch(b, v, lead, me)) return undefined;
    // Its owner out in the dark at night (#482): it keeps at their side, running there, and does
    // not stand off from the foe it may not yet go for (that would leave them alone with it).
    const outWithOwner = f.tactic.staysInLight && v.firelit?.(lead) === false;
    // Its owner leads (#465): it stands off from a foe, facing it, alert, until it may go in.
    // Only a foe after its owner or near them: one further off that has not noticed them it leaves
    // be, and keeps its place (it would only wake it).
    const watch = crewHeld(b, v);
    const watchAt = watch === null ? null : v.position(watch);
    const closing =
      watch !== null &&
      watchAt !== null &&
      (v.attackersOf(b.leader as number).includes(watch) ||
        v.attackersOf(b.eid).includes(watch) ||
        Math.hypot(watchAt.x - lead.x, watchAt.z - lead.z) <= 2 * f.tactic.standOff);
    if (watchAt && closing && !outWithOwner) {
      // Holding a foe it taunts, it holds on its owner's side of it, off the line between them (out
      // of their swing): the foe it draws comes to its owner. On its own side it backed away from
      // them, the foe after it, and its owner walked after both until the taunt ran out.
      let spot = f.tactic.taunt ? beside(b, v, me, watchAt, lead) : standOffFrom(b, v, me, watchAt);
      // And it keeps near its owner: it draws the foe to them, not away.
      const keep = f.tactic.taunt ? f.tactic.taunt.defendsBeyond - 1 : Number.POSITIVE_INFINITY;
      const out = Math.hypot(spot.x - lead.x, spot.z - lead.z);
      if (out > keep) {
        spot = {
          x: lead.x + ((spot.x - lead.x) * keep) / out,
          z: lead.z + ((spot.z - lead.z) * keep) / out,
        };
      }
      b.face = { x: watchAt.x, z: watchAt.z };
      if (Math.hypot(spot.x - me.x, spot.z - me.z) <= v.config.arriveDistance)
        goTo(b, null, 'STOP');
      else goTo(b, spot, 'RUN');
      return undefined;
    }
    // A foe near it that it has nothing to do with (#465: never idle in a fight): a warden stays
    // beside its owner turning to it; any other circles to and fro at its place, facing it,
    // growling. No bite, nothing shown.
    const near = nearFoe(b, v, me);
    const lv1 = v.velocity?.(b.leader as number) ?? null;
    if (near && !outWithOwner && (!lv1 || Math.hypot(lv1.x, lv1.z) < LEADER_MOVING)) {
      b.face = { x: near.x, z: near.z };
      const at = offFire(inView(b, v, lead, f), b, v, lead, f.slot);
      if (f.tactic.engage === 'ATTACKERS') {
        if (Math.hypot(at.x - me.x, at.z - me.z) <= v.config.arriveDistance) goTo(b, null, 'STOP');
        else goTo(b, at, 'WALK');
        return undefined;
      }
      // To and fro across the foe's line, about its place.
      const ax = near.x - at.x;
      const az = near.z - at.z;
      const len = Math.hypot(ax, az) || 1;
      const sway = SWAY * Math.sin((2 * Math.PI * v.tick) / v.ticks(SWAY_SECONDS) + b.eid);
      const spot = { x: at.x - (az / len) * sway, z: at.z + (ax / len) * sway };
      goTo(b, v.walkable(b, spot) ? spot : at, 'WALK');
      return undefined;
    }
    b.face = null;
    const gap = Math.hypot(lead.x - me.x, lead.z - me.z);
    const lv0 = v.velocity?.(b.leader as number) ?? null;
    const still = !lv0 || Math.hypot(lv0.x, lv0.z) < LEADER_MOVING;
    const place = offFire(
      still ? inView(b, v, lead, f) : placeBy(lead, v.yaw(b.leader as number), f),
      b,
      v,
      lead,
      f.slot,
    );
    const toPlace = Math.hypot(place.x - me.x, place.z - me.z);
    const lv = v.velocity?.(b.leader as number) ?? null;
    const leadSpeed = lv ? Math.hypot(lv.x, lv.z) : 0;
    if (leadSpeed >= LEADER_MOVING) {
      // Alongside a moving leader: aim a little ahead of its place, at their speed and a catch-up.
      // Its trot keeps to their pace and a little more (#481: at most a fifth more) while it is by
      // its place; off it (they turned, or it must make way) it hurries there as before.
      b.speedCap = leadSpeed + CATCH_UP * toPlace;
      if (gap <= f.runBeyond && toPlace <= PACE_NEAR)
        b.speedCap = Math.min(b.speedCap, leadSpeed * PACE_OVER);
      const ahead = offFire(
        { x: place.x + lv!.x * LEAD_SECONDS, z: place.z + lv!.z * LEAD_SECONDS },
        b,
        v,
        lead,
        f.slot,
      );
      const pace = gap > f.runBeyond || b.speedCap > b.def.walkSpeed ? 'RUN' : 'WALK';
      goTo(b, roundLeader(me, ahead, lead, f.slot), pace);
      return undefined;
    }
    // Near its place is enough, but not on the fire's stones, and not behind its leader (between
    // them and the camera behind them, where only its ears would show).
    const yaw = v.yaw(b.leader as number);
    const behind = (me.x - lead.x) * Math.sin(yaw) + (me.z - lead.z) * Math.cos(yaw);
    const onFire = offFire(me, b, v) !== me;
    const settled =
      toPlace <= f.radius * PLACE_SLACK &&
      !onFire &&
      behind <= BEHIND_SLACK &&
      gap >= STANDS_NO_NEARER;
    if (gap <= f.radius && settled && !(b.goal && b.pace !== 'STOP')) {
      goTo(b, null, 'STOP');
      // At its place it points at a foe it holds back from: a warning to its owner.
      b.face = watchAt ? { x: watchAt.x, z: watchAt.z } : null;
      return undefined;
    }
    // On its way it goes all the way to its place, not just back inside the radius.
    if (toPlace <= v.config.arriveDistance && !onFire && gap >= STANDS_NO_NEARER) {
      goTo(b, null, 'STOP');
      return undefined;
    }
    goTo(
      b,
      roundLeader(me, place, lead, f.slot),
      gap > f.runBeyond || (outWithOwner && toPlace > 1) ? 'RUN' : 'WALK',
    );
    return undefined;
  },
};

/** A foe this near a crew member it has nothing to do with, it faces (#465), metres. */
const NEAR_FOE = 4;
/** How far it sways to and fro at its place facing it, metres, and once in how long, seconds. */
const SWAY = 0.6;
const SWAY_SECONDS = 1.8;

/** The nearest foe within `NEAR_FOE` of a crew member that it knows of, or null (#465). */
function nearFoe(
  b: Brain,
  v: AiView,
  me: { x: number; z: number },
): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let d = NEAR_FOE;
  for (const [eid, a] of b.awareness) {
    if (a < v.config.alertAwareness || !v.isThreat(b, eid) || !v.targetable(eid)) continue;
    const p = v.position(eid);
    if (!p) continue;
    const gap = Math.hypot(p.x - me.x, p.z - me.z);
    if (gap <= d) {
      d = gap;
      best = p;
    }
  }
  return best;
}

/**
 * `p`, or a point off the camp fire's ring of stones (#465): the ring and a dog's length (its body
 * twice) are taken ground, lit or not; the place goes a body's width beyond. Pushed straight out, a place could land across the fire from
 * its leader, so it goes round the ring to the leader's side instead: `ARC_FROM_LEADER` metres round
 * from the point nearest them, on its own side (`slot`).
 */
export function offFire(
  p: { x: number; z: number },
  b: Brain,
  v: AiView,
  lead?: { x: number; z: number },
  slot = 0,
): { x: number; z: number } {
  const ring = v.fireRing?.() ?? null;
  if (!ring) return p;
  const keep = ring.radius + 2 * b.def.body.radius;
  if (Math.hypot(p.x - ring.x, p.z - ring.z) >= keep) return p;
  const from = lead ?? v.position(b.eid) ?? { x: ring.x + 1, z: ring.z };
  let a = Math.atan2(from.z - ring.z, from.x - ring.x);
  if (!lead) a = Math.atan2(p.z - ring.z, p.x - ring.x) || a;
  if (lead) a += (slot >= 0 ? 1 : -1) * (ARC_FROM_LEADER / keep);
  // A body's width beyond it, so the way round between two such places stays off it too.
  const out = keep + b.def.body.radius;
  return { x: ring.x + Math.cos(a) * out, z: ring.z + Math.sin(a) * out };
}

/** How far round the fire's ring from its leader a member's place goes, metres. */
const ARC_FROM_LEADER = 0.8;

/** How near the line to its place its leader may stand before a member goes round them, metres. */
const CLEAR = 1;
/** How far beside its leader it passes them, metres. */
const WIDE = 1.2;

/**
 * Where a member heads for `goal` without going through its leader's legs: when its leader stands
 * within `CLEAR` of the way there (a leader who turns back puts its place on their other side), it
 * goes round them first, on its own side of them, and so each takes its own way. Its own side is the
 * side of the line its leader is not on; on the line itself, the side its slot is on, so two in
 * mirrored places go round different sides.
 */
export function roundLeader(
  me: { x: number; z: number },
  goal: { x: number; z: number },
  lead: { x: number; z: number },
  slot: number,
): { x: number; z: number } {
  const dx = goal.x - me.x;
  const dz = goal.z - me.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) return goal;
  const lx = lead.x - me.x;
  const lz = lead.z - me.z;
  const along = (lx * dx + lz * dz) / len;
  // Only a leader between it and its goal is in the way.
  if (along <= 0 || along >= len) return goal;
  // Left of its way is (-dz, dx).
  const nx = -dz / len;
  const nz = dx / len;
  const off = lx * nx + lz * nz;
  if (Math.abs(off) >= CLEAR) return goal;
  const side = off > 1e-3 ? -1 : off < -1e-3 ? 1 : slot >= 0 ? 1 : -1;
  return { x: lead.x + nx * side * WIDE, z: lead.z + nz * side * WIDE };
}

/** How near its place a member stands still, as a share of the follow radius (0.6 m at 2.5 m). */
const PLACE_SLACK = 0.24;
/** How far behind its leader a member may stand still, metres (beside them, a little back). */
const BEHIND_SLACK = 0.3;
/** It stands no nearer its leader than this, metres (#481: 1.5 to 2.5 m, in view). */
const STANDS_NO_NEARER = 1.5;
/** Walking beside its leader it goes at most this much faster than them (#481). */
const PACE_OVER = 1.2;
/** ...while no further than this from its place, metres. */
const PACE_NEAR = 1;
/** A leader slower than this, m/s, counts as standing. */
const LEADER_MOVING = 0.3;
/** How much faster than its leader a member goes for each metre it is off its place, per second. */
const CATCH_UP = 1.5;
/** How far ahead of its place it aims while its leader moves, in seconds of their movement. */
const LEAD_SECONDS = 0.4;

/**
 * Where a member stands by a leader who stands still (#481: on a spot the camera sees): its place,
 * or if a trunk, tent or rock stands between the camera behind them and it, the mirrored place, or
 * one more to the side or more in front, the first the camera sees and it can stand on.
 */
function inView(
  b: Brain,
  v: AiView,
  lead: { x: number; z: number },
  f: { radius: number; slot: number },
): { x: number; z: number } {
  const yaw = v.yaw(b.leader as number);
  const y = v.position(b.leader as number)?.y ?? 0;
  // The camera: behind them and above, about where the game's stands.
  const eye = {
    x: lead.x + Math.sin(yaw) * CAMERA_BACK,
    y: y + CAMERA_UP,
    z: lead.z + Math.cos(yaw) * CAMERA_BACK,
  };
  const side = f.slot >= 0 ? 1 : -1;
  for (const slot of [f.slot, -f.slot, side * 1.7, -side * 1.7, side * 2.9, -side * 2.9]) {
    const p = placeBy(lead, yaw, { radius: f.radius, slot });
    if (!v.walkable(b, p)) continue;
    if (!v.clearBetween || v.clearBetween(eye, { x: p.x, y: y + SEEN_AT, z: p.z })) return p;
  }
  return placeBy(lead, yaw, f);
}
/** The camera stands about this far behind the player and this high, metres (the game's 3.4 to 4.8 m back). */
const CAMERA_BACK = 4;
const CAMERA_UP = 1.8;
/** Seen at this height: its back and head. */
const SEEN_AT = 0.3;

/** Where a member stands round its leader: `slot` radians from behind them, at 0.8 of the radius (2 m at 2.5 m, #481). */
export function placeBy(
  lead: { x: number; z: number },
  yaw: number,
  f: { radius: number; slot: number },
): { x: number; z: number } {
  // Facing yaw looks along (-sin yaw, -cos yaw): behind is (sin yaw, cos yaw).
  const a = yaw + f.slot;
  const r = f.radius * 0.8;
  return { x: lead.x + Math.sin(a) * r, z: lead.z + Math.cos(a) * r };
}

/**
 * The foe its role takes on now (#465), or null: of those near its owner it may fight (its owner's
 * attackers, and for `THREATS` any it perceives), the nearest or the most hurt, of those it is free
 * to fight (`crewHeld` keeps the rest).
 */
export function crewTarget(b: Brain, v: AiView): number | null {
  return crewFoes(b, v).fight;
}

/** The foe it holds back from now (#465: its owner leads), or null. */
export function crewHeld(b: Brain, v: AiView): number | null {
  return crewFoes(b, v).held;
}

function crewFoes(b: Brain, v: AiView): { fight: number | null; held: number | null } {
  const none = { fight: null, held: null };
  const f = b.follow;
  if (!f || b.leader === null) return none;
  const t = f.tactic;
  if (t.breakOffBelowHealth > 0 && v.healthShare(b.eid) < t.breakOffBelowHealth) return none;
  // Commanded (#465): the foe it was sent at, while it lasts; or, keeping to a place, the nearest
  // foe it knows of near that place (its owner is not there to lead it in).
  const order = b.order ?? null;
  if (order?.target != null) {
    return v.targetable(order.target) && v.isThreat(b, order.target)
      ? { fight: order.target, held: null }
      : none;
  }
  if (order?.anchor) return { fight: nearAnchor(b, v, order.anchor, order.radius), held: null };
  const foes = new Set<number>(v.attackersOf(b.leader));
  if (t.engage === 'THREATS') {
    for (const [eid, a] of b.awareness) if (a >= v.config.alertAwareness) foes.add(eid);
  }
  const me = v.position(b.eid);
  const lead = v.position(b.leader);
  if (!me || !lead) return none;
  // What it remembers of foes that are gone goes with them.
  for (const eid of b.joined) if (!v.targetable(eid)) b.joined.delete(eid);
  for (const eid of b.nearOwnerSince.keys()) if (!foes.has(eid)) b.nearOwnerSince.delete(eid);
  let fight: number | null = null;
  let held: number | null = null;
  let fightScore = Number.POSITIVE_INFINITY;
  let heldScore = Number.POSITIVE_INFINITY;
  // At night by the camp fire (#482): whether its owner is in the light.
  const ownerLit = t.staysInLight ? (v.firelit?.(lead) ?? null) : null;
  for (const eid of [...foes].sort((x, y) => x - y)) {
    if (!v.isThreat(b, eid) || !v.targetable(eid)) continue;
    const at = v.position(eid);
    if (!withinLeash(b, at) || !at) continue;
    const score =
      t.prefer === 'WEAKEST' ? v.healthShare(eid) : Math.hypot(at.x - me.x, at.z - me.z);
    if (ownerLit !== null && !lightAllows(b, v, eid, at, ownerLit)) {
      if (score < heldScore) {
        held = eid;
        heldScore = score;
      }
      continue;
    }
    if (free(b, v, eid, at, lead)) {
      if (score < fightScore) {
        fight = eid;
        fightScore = score;
      }
    } else if (score < heldScore) {
      held = eid;
      heldScore = score;
    }
  }
  return { fight, held: fight === null ? held : null };
}

/** The nearest threat it is alert to within `radius` of `anchor` (#465: held, or guarding). */
function nearAnchor(
  b: Brain,
  v: AiView,
  anchor: { x: number; z: number },
  radius: number,
): number | null {
  const me = v.position(b.eid);
  if (!me) return null;
  let best: number | null = null;
  let d = Number.POSITIVE_INFINITY;
  for (const [eid, a] of [...b.awareness].sort((x, y) => x[0] - y[0])) {
    if (a < v.config.alertAwareness || !v.isThreat(b, eid) || !v.targetable(eid)) continue;
    const at = v.position(eid);
    if (!at || Math.hypot(at.x - anchor.x, at.z - anchor.z) > radius) continue;
    const gap = Math.hypot(at.x - me.x, at.z - me.z);
    if (gap < d) {
      d = gap;
      best = eid;
    }
  }
  return best;
}

/**
 * At night by the camp fire (#482, `staysInLight`): a foe out in the dark it may go for only once
 * its owner is out there too and their fight has begun (it or its owner struck or was struck by
 * it, or it strikes at either). One in the light it may always. A fight begun out there ends for
 * it when its owner is back in the light.
 */
function lightAllows(
  b: Brain,
  v: AiView,
  foe: number,
  at: { x: number; z: number },
  ownerLit: boolean,
): boolean {
  if (v.firelit?.(at) !== false) return true;
  if (ownerLit) {
    b.joined.delete(foe);
    return false;
  }
  return (
    b.joined.has(foe) ||
    b.struckBy.has(foe) ||
    !!v.strikingAt?.(foe, b.leader as number) ||
    !!v.strikingAt?.(foe, b.eid)
  );
}

/** It stands guard against one out in the dark no further than this from its owner, metres. */
const EDGE_WATCH = 9;
/** ...this far out from its owner towards it, metres, and no nearer the edge than `EDGE_KEEP`. */
const EDGE_GUARD = 1.4;
const EDGE_KEEP = 1;
/** It shifts this far either way across the line, metres, once in this long, seconds. */
const EDGE_SHIFT = 0.5;
const EDGE_SHIFT_SECONDS = 2.2;

/**
 * The guard at the light's edge (#482): while its owner is in the camp fire's light at night and
 * one it may not go for (out in the dark) is within `EDGE_WATCH` of them, it stands between them
 * and it, on the light's side, faces it and shifts about; `edgeWatch` says whom it growls at.
 * Returns whether it is on guard.
 */
function edgeWatch(
  b: Brain,
  v: AiView,
  lead: { x: number; z: number },
  me: { x: number; z: number },
): boolean {
  b.edgeWatch = null;
  const f = b.follow!;
  const light = f.tactic.staysInLight ? (v.nightLight?.() ?? null) : null;
  if (!light || Math.hypot(lead.x - light.x, lead.z - light.z) >= light.r) return false;
  let foe: number | null = null;
  let at: { x: number; z: number } | null = null;
  let best = EDGE_WATCH;
  for (const eid of new Set([...b.awareness.keys(), ...v.attackersOf(b.leader as number)])) {
    if (
      (b.awareness.get(eid) ?? 0) < v.config.alertAwareness &&
      !v.attackersOf(b.leader as number).includes(eid)
    )
      continue;
    if (!v.isThreat(b, eid) || !v.targetable(eid)) continue;
    const p = v.position(eid);
    if (!p || Math.hypot(p.x - light.x, p.z - light.z) < light.r) continue;
    const d = Math.hypot(p.x - lead.x, p.z - lead.z);
    if (d < best) {
      best = d;
      foe = eid;
      at = p;
    }
  }
  if (foe === null || !at) return false;
  b.edgeWatch = foe;
  const d = Math.max(best, 1e-3);
  const ux = (at.x - lead.x) / d;
  const uz = (at.z - lead.z) / d;
  const shift = EDGE_SHIFT * Math.sin((2 * Math.PI * v.tick) / v.ticks(EDGE_SHIFT_SECONDS) + b.eid);
  let spot = {
    x: lead.x + ux * Math.min(EDGE_GUARD, d * 0.6) - uz * shift,
    z: lead.z + uz * Math.min(EDGE_GUARD, d * 0.6) + ux * shift,
  };
  // On the light's side of its edge.
  const out = Math.hypot(spot.x - light.x, spot.z - light.z);
  const keep = light.r - EDGE_KEEP;
  if (out > keep) {
    spot = {
      x: light.x + ((spot.x - light.x) * keep) / out,
      z: light.z + ((spot.z - light.z) * keep) / out,
    };
  }
  b.face = { x: at.x, z: at.z };
  const gap = Math.hypot(spot.x - me.x, spot.z - me.z);
  if (gap <= v.config.arriveDistance * 0.5) goTo(b, null, 'STOP');
  else goTo(b, spot, gap > 2 ? 'RUN' : 'WALK');
  return true;
}

/** Whether it may go in on `foe` (#465): see `holdBackSeconds`. */
function free(
  b: Brain,
  v: AiView,
  foe: number,
  at: { x: number; z: number },
  lead: { x: number; z: number },
): boolean {
  const t = b.follow!.tactic;
  if (t.holdBackSeconds <= 0 || b.joined.has(foe)) return true;
  if (v.strikingAt?.(foe, b.leader as number)) {
    b.joined.add(foe);
    return true;
  }
  // Struck itself (or being struck): in at once; a taunting one only holds it, unless its owner is
  // down or too far to be in the fight soon, and it must defend itself.
  if (b.struckBy.has(foe) || v.strikingAt?.(foe, b.eid)) {
    const me = v.position(b.eid);
    const alone =
      !v.targetable(b.leader as number) ||
      (!!me && Math.hypot(me.x - lead.x, me.z - lead.z) > (t.taunt?.defendsBeyond ?? 0));
    if (!t.taunt || alone) {
      b.joined.add(foe);
      return true;
    }
  }
  // The clock runs only while it is close and going for the owner: not while it is busy with a
  // member beside them (that member alone is in, struck), #465.
  const forOwner = v.attackersOf(b.leader as number).includes(foe);
  if (!forOwner || Math.hypot(at.x - lead.x, at.z - lead.z) > t.standOff) {
    b.nearOwnerSince.delete(foe);
    return false;
  }
  const since = b.nearOwnerSince.get(foe) ?? v.tick;
  b.nearOwnerSince.set(foe, since);
  if (v.tick - since >= v.ticks(t.holdBackSeconds)) {
    b.joined.add(foe);
    return true;
  }
  return false;
}

/** How far off the line from a foe to its owner a taunter holds it, radians (50 degrees). */
const BESIDE = (50 * Math.PI) / 180;

/**
 * Where a taunter holds `foe` (#465): `standOff` from it, towards its owner but `BESIDE` off the
 * line between them, on the side it is already on; never on the fire's stones.
 */
function beside(
  b: Brain,
  v: AiView,
  me: { x: number; z: number },
  foe: { x: number; z: number },
  lead: { x: number; z: number },
): { x: number; z: number } {
  const d = b.follow!.tactic.standOff;
  const tx = lead.x - foe.x;
  const tz = lead.z - foe.z;
  const len = Math.hypot(tx, tz);
  if (len < 1e-3) return standOffFrom(b, v, me, foe);
  const ux = tx / len;
  const uz = tz / len;
  // Which side of the line it is on: it holds on that one, so it need not cross the line.
  const side = ux * (me.z - foe.z) - uz * (me.x - foe.x) >= 0 ? 1 : -1;
  const a = BESIDE * side;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const dx = ux * c - uz * sn;
  const dz = ux * sn + uz * c;
  return offFire({ x: foe.x + dx * d, z: foe.z + dz * d }, b, v);
}

/**
 * Where it holds back from `foe`: `standOff` from it, on its own side, and never on the fire's
 * stones.
 */
function standOffFrom(
  b: Brain,
  v: AiView,
  me: { x: number; z: number },
  foe: { x: number; z: number },
): { x: number; z: number } {
  const d = b.follow!.tactic.standOff;
  let dx = me.x - foe.x;
  let dz = me.z - foe.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) {
    dx = 1;
    dz = 0;
  } else {
    dx /= len;
    dz /= len;
  }
  return offFire({ x: foe.x + dx * d, z: foe.z + dz * d }, b, v);
}
