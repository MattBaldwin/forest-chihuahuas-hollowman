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
      b.target = foe;
      return 'CHASE';
    }
    const gap = Math.hypot(lead.x - me.x, lead.z - me.z);
    const place = offFire(placeBy(lead, v.yaw(b.leader as number), f), b, v, lead, f.slot);
    const toPlace = Math.hypot(place.x - me.x, place.z - me.z);
    const lv = v.velocity?.(b.leader as number) ?? null;
    const leadSpeed = lv ? Math.hypot(lv.x, lv.z) : 0;
    if (leadSpeed >= LEADER_MOVING) {
      // Alongside a moving leader: aim a little ahead of its place, at their speed and a catch-up.
      b.speedCap = leadSpeed + CATCH_UP * toPlace;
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
    const settled = toPlace <= f.radius * PLACE_SLACK && !onFire && behind <= BEHIND_SLACK;
    if (gap <= f.radius && settled && !(b.goal && b.pace !== 'STOP')) {
      goTo(b, null, 'STOP');
      b.face = null;
      return undefined;
    }
    // On its way it goes all the way to its place, not just back inside the radius.
    if (toPlace <= v.config.arriveDistance && !onFire) {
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
/** A leader slower than this, m/s, counts as standing. */
const LEADER_MOVING = 0.3;
/** How much faster than its leader a member goes for each metre it is off its place, per second. */
const CATCH_UP = 1.5;
/** How far ahead of its place it aims while its leader moves, in seconds of their movement. */
const LEAD_SECONDS = 0.4;

/** Where a member stands round its leader: `slot` radians from behind them, at 0.6 of the radius. */
export function placeBy(
  lead: { x: number; z: number },
  yaw: number,
  f: { radius: number; slot: number },
): { x: number; z: number } {
  // Facing yaw looks along (-sin yaw, -cos yaw): behind is (sin yaw, cos yaw).
  const a = yaw + f.slot;
  const r = f.radius * 0.6;
  return { x: lead.x + Math.sin(a) * r, z: lead.z + Math.cos(a) * r };
}

/**
 * The foe a crew member's role has it take on now (#465), or null. Only within its role's
 * `engageRadius` of its leader, never a wild chihuahua, and nothing while it is below its role's
 * `breakOffBelowHealth`. `ATTACKERS` (a `WARDEN`): only foes going for its leader. `THREATS`: those,
 * and any foe it is alert to. Of those, the nearest to it, or the most hurt (`prefer`).
 */
export function crewTarget(b: Brain, v: AiView): number | null {
  const f = b.follow;
  if (!f || b.leader === null) return null;
  const t = f.tactic;
  if (t.breakOffBelowHealth > 0 && v.healthShare(b.eid) < t.breakOffBelowHealth) return null;
  const foes = new Set<number>(v.attackersOf(b.leader));
  if (t.engage === 'THREATS') {
    for (const [eid, a] of b.awareness) if (a >= v.config.alertAwareness) foes.add(eid);
  }
  const me = v.position(b.eid);
  if (!me) return null;
  let best: number | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const eid of [...foes].sort((x, y) => x - y)) {
    if (!v.isThreat(b, eid) || !v.targetable(eid)) continue;
    const at = v.position(eid);
    if (!withinLeash(b, at) || !at) continue;
    const score =
      t.prefer === 'WEAKEST' ? v.healthShare(eid) : Math.hypot(at.x - me.x, at.z - me.z);
    if (score < bestScore) {
      best = eid;
      bestScore = score;
    }
  }
  return best;
}
