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
    if (watchAt && closing) {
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
    goTo(b, roundLeader(me, place, lead, f.slot), gap > f.runBeyond ? 'RUN' : 'WALK');
    return undefined;
  },
};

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
  for (const eid of [...foes].sort((x, y) => x - y)) {
    if (!v.isThreat(b, eid) || !v.targetable(eid)) continue;
    const at = v.position(eid);
    if (!withinLeash(b, at) || !at) continue;
    const score =
      t.prefer === 'WEAKEST' ? v.healthShare(eid) : Math.hypot(at.x - me.x, at.z - me.z);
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
