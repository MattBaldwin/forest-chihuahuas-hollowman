import { arrived, goTo, type AiView, type Brain, type Pace } from './brain';
import type { PathPoint } from './nav/path';

/** How far outside the camp fire's keep-out it stands or prowls, metres (#52). */
export const FIRE_EDGE = 0.3;
/** ...and how far out it prowls: a step straight on along the edge never cuts into it. */
export const PROWL_EDGE = 0.6;
/**
 * Laying siege, or kept off someone in the light, it waits this far out past the edge, metres
 * (#482: nobody at the rim is struck by surprise).
 */
export const WAITS_OUT = 2;
/** Laying siege, it keeps within this of its place round the fire from the nearest foe, radians (#482). */
const SLOT_SWING = 0.3;
/** Held up on its way in, it steps this far aside, metres. */
const STEPS_ASIDE = 3;
/** Barred on its way to its place, it prowls as it will this long, seconds. */
const SLOT_AGAIN_SECONDS = 6;
/** Further than this from its place it hurries round, radians. */
const SLOT_HURRIES = 1;
/** Places are this far round from the foe's bearing at most, either side, radians (about 70°). */
const SLOT_SPREAD = 1.2;
/** One that avoids light stands this much further out than where it gets too bright, metres. */
const LIGHT_EDGE = 0.9;
/** Steps outward in search of a spot it can stand on (a trunk, a tent, light it avoids), metres. */
const OUTWARD = 0.5;
/** It looks no further out than this for one, metres. */
const OUT_TO = 8;
/** Prowling, each goal is this far on along the edge, metres. */
const STRIDE = 3;
/** How often it turns round and prowls the other way, per goal reached. */
const TURNS_ROUND = 0.15;
/** Within this of the edge it goes round it; from further out it comes straight in, metres. */
const AT_EDGE = 3;
/** Further out than this it hurries: no one is there to see it yet, metres. */
const HURRIES = 20;
/** It moves less than this in `HELD_UP_SECONDS`: something is in its way, metres. */
const HELD_UP = 0.5;
const HELD_UP_SECONDS = 1;
/** ... and it tries again from this far round, radians. */
const ANOTHER_WAY = 0.5;
/** Hemmed in at the edge (a lantern beside it, a wall), it draws back into the dark this far, metres. */
const DRAWS_BACK = 4;
/** Turned back by something in its way, it keeps to its new way this long, seconds. */
const TURNED_SECONDS = 2;
/** Turned back twice within this, seconds, it is hemmed in. */
const HEMMED_SECONDS = 0.5;
/** It looks again at where the edge is this often, seconds (the fire burns down). */
const LOOKS_SECONDS = 0.5;

/** Whether `at` is where the camp fire keeps `b` from (#52). */
export function barred(b: Brain, v: AiView, at: { x: number; z: number }): boolean {
  const out = v.keepOut(b);
  return out !== null && Math.hypot(at.x - out.x, at.z - out.z) < out.r;
}

/**
 * The nearest it can stand to the camp fire at `angle` from it: just outside its safe zone, out of
 * light it avoids, on ground it can walk. Null when there is no fire, or no such spot that way.
 */
export function edgeSpot(
  b: Brain,
  v: AiView,
  angle: number,
  edge: number = PROWL_EDGE,
): PathPoint | null {
  const out = v.keepOut(b);
  if (!out) return null;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const avoids = b.def.light.kind === 'AVOID';
  for (let r = out.r + edge; r <= out.r + OUT_TO; r += OUTWARD) {
    const spot = { x: out.x + cos * r, z: out.z + sin * r };
    // Dark enough here but too bright a step further in: it would stop short of this spot.
    const step = { x: spot.x - cos * LIGHT_EDGE, z: spot.z - sin * LIGHT_EDGE };
    if (avoids && v.tooBright(b, step)) continue;
    if (!v.walkable(b, spot)) continue;
    return spot;
  }
  return null;
}

/** Where it can go to be as near `at` as the camp fire lets it: `at` itself, or the edge by it. */
export function asNearAs(b: Brain, v: AiView, at: PathPoint | null): PathPoint | null {
  const out = v.keepOut(b);
  if (!at || !out || !barred(b, v, at)) return at;
  const me = v.position(b.eid) ?? at;
  const from = Math.hypot(at.x - out.x, at.z - out.z) > 1e-3 ? at : me;
  const angle = Math.atan2(from.z - out.z, from.x - out.x);
  return edgeSpot(b, v, angle) ?? at;
}

/**
 * The bearing from the camp fire of where somebody at `at`, inside `edge` metres of it, who looks
 * along `yaw`, sees the edge of its light.
 */
export function inSight(
  out: { x: number; z: number },
  at: { x: number; z: number },
  yaw: number,
  edge: number,
): number {
  const x = at.x - out.x;
  const z = at.z - out.z;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const along = x * fx + z * fz;
  const far = Math.sqrt(Math.max(0, along * along - x * x - z * z + edge * edge)) - along;
  return Math.atan2(z + fz * far, x + fx * far);
}

/** A spot this much further out than the safe zone's edge is no place to prowl, metres. */
const FAR_OUT = 3;
/** Places tried on top of one each, when some of them are no good. */
const SPARE_PLACES = 10;

/**
 * The bearing of place `at` (counted round the fire) of `of` in a row before the camp fire, `gap`
 * apart and as near `towards` as can be, leaving out where it cannot get close to the fire: light
 * from elsewhere, water, a wall.
 */
export function placeInRow(
  b: Brain,
  v: AiView,
  towards: number,
  row: { at: number; of: number },
  gap: number,
): number {
  const out = v.keepOut(b);
  const good: number[] = [];
  // An even row has its middle between two places.
  const first = row.of % 2 === 0 ? 0.5 : 0;
  for (let i = 0; out && i < row.of + SPARE_PLACES && good.length < row.of; i++) {
    const by = (first + Math.ceil(i / 2) * (i % 2 === 0 ? -1 : 1)) * gap;
    if (Math.abs(by) > Math.PI) break;
    const spot = edgeSpot(b, v, towards + by);
    if (spot && Math.hypot(spot.x - out.x, spot.z - out.z) < out.r + FAR_OUT) good.push(by);
  }
  good.sort((x, y) => x - y);
  return towards + (good[Math.min(row.at, good.length - 1)] ?? 0);
}

/** Going round what stops it on its way to someone, it steps this far aside, metres. */
const SIDESTEP = 5;

/**
 * One that runs at its target and gets nowhere (light it avoids across its way, something it cannot
 * push aside) goes off to one side for a while and tries from there; to the other side the next
 * time. Whether it is doing so.
 */
export function goesRound(b: Brain, v: AiView, me: PathPoint, to: PathPoint): boolean {
  if (b.watched) return false;
  const aside = v.tick < b.siegeLook && b.goal !== null && !arrived(b, v);
  if (aside && !b.blocked) return true;
  if (!aside && !isHeldUp(b, v, me)) return false;
  b.siegeFrom = null;
  b.prowlDir = -b.prowlDir;
  const ahead = Math.atan2(to.z - me.z, to.x - me.x);
  for (const by of [1.2, 2, -1.2, -2]) {
    const a = ahead + by * b.prowlDir;
    const spot = { x: me.x + Math.cos(a) * SIDESTEP, z: me.z + Math.sin(a) * SIDESTEP };
    if (!v.walkable(b, spot) || !darkStep(b, v, me, spot)) continue;
    b.siegeLook = v.tick + v.ticks(TURNED_SECONDS);
    turnTo(b, spot, 'RUN');
    return true;
  }
  return false;
}

/**
 * The camp fire's light is in its way when its straight way passes nearer it than this past its
 * body, metres: the fire's steering turns it aside that far out already, and it slides along the
 * edge (#482).
 */
const WAY_CLEAR = 0.5;
/** Going round the camp fire's light to someone beyond it, it keeps this much further out, metres. */
const ROUND_CLEAR = 1;

/**
 * Whether the straight way from `from` to `to` crosses the camp fire's light (#482): `reach` past
 * its keep-out, as far as the one going keeps from it, with its body and `WAY_CLEAR`. False with
 * no fire, or when either end lies that near it already (the campfire rule decides there).
 */
export function lightBetween(
  b: Brain,
  v: AiView,
  from: PathPoint,
  to: PathPoint,
  reach: number,
): boolean {
  const out = v.keepOut(b);
  if (!out) return false;
  const r = out.r + reach + b.def.body.radius + WAY_CLEAR;
  if (Math.hypot(from.x - out.x, from.z - out.z) < r) return false;
  if (Math.hypot(to.x - out.x, to.z - out.z) < r) return false;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len2 = dx * dx + dz * dz;
  const k = len2 > 0 ? ((out.x - from.x) * dx + (out.z - from.z) * dz) / len2 : 0;
  const s = Math.min(1, Math.max(0, k));
  return Math.hypot(from.x + dx * s - out.x, from.z + dz * s - out.z) < r;
}

/**
 * The way round the camp fire's light to `to` beyond it (#482: a hunter that came up on the far
 * side of the fire ran into its light and stopped there): a spot where its way touches the light,
 * `ROUND_CLEAR` outside it, on the side that is the shorter way round. Null when the light is not
 * in the way.
 */
export function roundTheLight(
  b: Brain,
  v: AiView,
  me: PathPoint,
  to: PathPoint,
  reach: number,
): PathPoint | null {
  const out = v.keepOut(b);
  if (!out || !lightBetween(b, v, me, to, reach)) return null;
  const r = out.r + reach + b.def.body.radius + WAY_CLEAR + ROUND_CLEAR;
  const d = Math.hypot(me.x - out.x, me.z - out.z);
  const mine = Math.atan2(me.z - out.z, me.x - out.x);
  const theirs = Math.atan2(to.z - out.z, to.x - out.x);
  const turn = Math.atan2(Math.sin(theirs - mine), Math.cos(theirs - mine));
  const side = turn >= 0 ? 1 : -1;
  // Where its way touches the circle; once on it, a little further round.
  const along = d > r + 0.5 ? Math.acos(r / d) : Math.min(Math.abs(turn), 0.6);
  const a = mine + side * along;
  const spot = { x: out.x + Math.cos(a) * r, z: out.z + Math.sin(a) * r };
  return v.walkable(b, spot) ? spot : null;
}

/** Whether the place it keeps to lies where the camp fire keeps it from: it lays siege to it. */
export function besieges(b: Brain, v: AiView): boolean {
  return !b.def.flight && barred(b, v, b.home);
}

/** Whether it is as near `at`, somewhere the camp fire keeps it from, as it is going to get. */
export function heldOff(b: Brain, v: AiView, at: { x: number; z: number }): boolean {
  if (!barred(b, v, at)) return false;
  if (besieges(b, v)) return true;
  const out = v.keepOut(b);
  const me = v.position(b.eid);
  return !!out && !!me && Math.hypot(me.x - out.x, me.z - out.z) <= out.r + AT_EDGE;
}

/** Off another way at once: what it had found of the old one does not count any more. */
export function turnTo(b: Brain, spot: PathPoint, pace: Pace): void {
  goTo(b, spot, pace);
  b.blocked = false;
  b.path = [];
  b.pathGoal = null;
}

/** Whether its first step from `me` towards `to` stays out of light it avoids. */
function darkStep(b: Brain, v: AiView, me: PathPoint, to: PathPoint): boolean {
  const d = Math.hypot(to.x - me.x, to.z - me.z) || 1;
  return !v.tooBright(b, { x: me.x + (to.x - me.x) / d, z: me.z + (to.z - me.z) / d });
}

/** A spot away from the camp fire, further into the dark, as straight out as it can, or null. */
function intoTheDark(b: Brain, v: AiView, me: PathPoint): PathPoint | null {
  const out = v.keepOut(b);
  if (!out) return null;
  const straight = Math.atan2(me.z - out.z, me.x - out.x);
  for (const by of [0, 0.7, -0.7, 1.4, -1.4]) {
    const a = straight + by * b.prowlDir;
    const spot = { x: me.x + Math.cos(a) * DRAWS_BACK, z: me.z + Math.sin(a) * DRAWS_BACK };
    if (v.walkable(b, spot) && darkStep(b, v, me, spot) && !v.taken(b, me, spot)) return spot;
  }
  return null;
}

/** Whether it has got nowhere for a while, though it is trying to. */
export function isHeldUp(b: Brain, v: AiView, me: PathPoint): boolean {
  if (!b.siegeFrom || Math.hypot(me.x - b.siegeFrom.x, me.z - b.siegeFrom.z) > HELD_UP) {
    b.siegeFrom = { x: me.x, z: me.z };
    b.siegeSince = v.tick;
  }
  return v.tick - b.siegeSince >= v.ticks(HELD_UP_SECONDS);
}

/** Turned back again so soon: both ways are shut. Says so every second time, to try them all. */
function isHemmed(b: Brain, v: AiView, heldUp: boolean): boolean {
  const soon = v.ticks(HEMMED_SECONDS + (heldUp ? HELD_UP_SECONDS : 0));
  const hemmed = v.tick - b.turnedAt <= soon;
  b.turnedAt = hemmed ? Number.NEGATIVE_INFINITY : v.tick;
  return hemmed;
}

/**
 * Something stops one that prowls at the edge (light from elsewhere, a wall, one of its
 * own held still): it turns and goes the
 * other way for a while; stopped that way too, it draws back into the dark. Whether it is doing so.
 */
export function turnedBack(b: Brain, v: AiView, me: PathPoint): boolean {
  const heldUp = isHeldUp(b, v, me);
  if (b.blocked || heldUp) {
    const hemmed = isHemmed(b, v, heldUp);
    b.prowlDir = -b.prowlDir;
    b.siegeFrom = null;
    b.siegeLook = v.tick + v.ticks(TURNED_SECONDS);
    const back = hemmed ? intoTheDark(b, v, me) : null;
    const out = v.keepOut(b);
    if (!out) return false;
    const mine = Math.atan2(me.z - out.z, me.x - out.x);
    // The new way, unless its first step is into light: then the old one after all.
    const ways = [b.prowlDir, -b.prowlDir].map((way) =>
      edgeSpot(
        b,
        v,
        mine + (way * STRIDE) / Math.max(out.r, Math.hypot(me.x - out.x, me.z - out.z)),
      ),
    );
    const on = back ?? ways.find((to) => to && darkStep(b, v, me, to)) ?? intoTheDark(b, v, me);
    if (on) turnTo(b, on, 'WALK');
  }
  return v.tick < b.siegeLook && b.goal !== null && !arrived(b, v);
}

/** Start again from here: the next look picks a goal. */
export function startSiege(b: Brain, v: AiView): void {
  const me = v.position(b.eid);
  goTo(b, null, 'STOP');
  b.besieging = true;
  b.siegeFrom = me ? { x: me.x, z: me.z } : null;
  b.siegeSince = v.tick;
  b.siegeLook = v.tick;
}

/**
 * Lays siege to a burning camp fire (#51, #52): comes in from the dark to the edge of the light,
 * then prowls round it, looking in, now one way and now the other. The edge is looked for afresh
 * twice a second, so it presses in as the fire burns down. It never waits: held up on the way
 * (a thicket, water, no path), it tries from further round.
 */
export function laySiege(b: Brain, v: AiView): void {
  const me = v.position(b.eid);
  const out = v.keepOut(b);
  if (!me || !out) return;
  // No way found to where it was going (it got no nearer by the path it had): barred too.
  const noWay =
    b.path.length === 0 &&
    b.goal !== null &&
    b.failedGoal !== null &&
    Math.hypot(b.goal.x - b.failedGoal.x, b.goal.z - b.failedGoal.z) < 0.5;
  const heldUp = isHeldUp(b, v, me) || noWay;
  const there = !b.goal || Math.hypot(me.x - b.goal.x, me.z - b.goal.z) <= v.config.arriveDistance;
  if (!there && !heldUp && !b.blocked && v.tick < b.siegeLook) return;
  b.siegeLook = v.tick + v.ticks(LOOKS_SECONDS);

  const d = Math.hypot(me.x - out.x, me.z - out.z);
  const mine = Math.atan2(me.z - out.z, me.x - out.x);
  const here = edgeSpot(b, v, mine, WAITS_OUT);
  const edge = here ? Math.hypot(here.x - out.x, here.z - out.z) : out.r + WAITS_OUT;
  // Where it wants to be round the fire: on the nearest foe's side, in its own place (#482).
  const want = placeRound(b, v, out);
  if (heldUp || b.blocked) {
    b.prowlDir = -b.prowlDir;
    b.siegeFrom = null;
  }
  if (d > edge + AT_EDGE) {
    b.face = null;
    const pace: Pace = d > edge + HURRIES ? 'RUN' : 'WALK';
    // Held up on its way in by something it cannot pass: a step to the side first (#482).
    if (heldUp) {
      const to = Math.atan2(out.z - me.z, out.x - me.x);
      for (const by of [1.2, -1.2, 2, -2]) {
        const a = to + by * b.prowlDir;
        const spot = { x: me.x + Math.cos(a) * STEPS_ASIDE, z: me.z + Math.sin(a) * STEPS_ASIDE };
        if (!v.walkable(b, spot)) continue;
        turnTo(b, spot, pace);
        return;
      }
    }
    // Straight in, unless that way is barred: then from the side, a new one each time.
    const aside = heldUp || b.blocked ? ANOTHER_WAY * (0.5 + v.rng.next()) * b.prowlDir : 0;
    if (b.goal && aside === 0 && !there) {
      const r = Math.hypot(b.goal.x - out.x, b.goal.z - out.z);
      const at = Math.atan2(b.goal.z - out.z, b.goal.x - out.x);
      const now = edgeSpot(b, v, at, WAITS_OUT);
      // The goal it has still lies on the edge: keep to it.
      if (now && Math.abs(Math.hypot(now.x - out.x, now.z - out.z) - r) < 1) {
        b.pace = pace;
        return;
      }
    }
    for (const by of [
      aside,
      -aside,
      ANOTHER_WAY,
      -ANOTHER_WAY,
      2 * ANOTHER_WAY,
      -2 * ANOTHER_WAY,
    ]) {
      const spot = edgeSpot(b, v, (want !== null && pace === 'WALK' ? want : mine) + by, WAITS_OUT);
      if (!spot) continue;
      if (aside === 0) goTo(b, spot, pace);
      else turnTo(b, spot, pace);
      return;
    }
    return;
  }
  // Still inside (the fire grew over it): straight out first, the shortest way.
  if (here && d < out.r + FIRE_EDGE) {
    goTo(b, here, 'WALK');
    return;
  }
  // At the edge: round it, looking in.
  b.face = { x: out.x, z: out.z };
  const back = (heldUp || b.blocked) && isHemmed(b, v, heldUp) ? intoTheDark(b, v, me) : null;
  if (back) {
    b.siegeLook = v.tick + v.ticks(TURNED_SECONDS);
    turnTo(b, back, 'WALK');
    return;
  }
  // Barred on its way there (a trunk, a tent, water): it goes round as it will for a while.
  if (heldUp || b.blocked) b.slotAgain = v.tick + v.ticks(SLOT_AGAIN_SECONDS);
  const keeps = want !== null && v.tick >= (b.slotAgain ?? 0);
  const off = keeps ? wrapAngle(want - mine) : 0;
  if (keeps && Math.abs(off) > SLOT_SWING) b.prowlDir = Math.sign(off);
  else if (there && b.goal && v.rng.next() < TURNS_ROUND) b.prowlDir = -b.prowlDir;
  const pace: Pace = Math.abs(off) > SLOT_HURRIES ? 'RUN' : 'WALK';
  // Not into another coming the other way: the two would only push against each other.
  const ways = [b.prowlDir, -b.prowlDir];
  const next = ways.map((way) => edgeSpot(b, v, mine + (way * STRIDE) / edge, WAITS_OUT));
  const free = next.findIndex((spot) => spot !== null && !v.taken(b, me, spot));
  for (const i of free > 0 ? [1, 0] : [0, 1]) {
    const spot = next[i];
    const way = ways[i];
    if (!spot || way === undefined) continue;
    if (i === 1 && keeps) b.slotAgain = v.tick + v.ticks(SLOT_AGAIN_SECONDS);
    b.prowlDir = way;
    goTo(b, spot, pace);
    return;
  }
  if (here) goTo(b, here, 'WALK');
}

const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Its place round the fire while it lays siege (#482): the nearest foe's bearing from the fire,
 * turned by its own slot, so the wave waits on that foe's side, from both sides of them. Null
 * when no foe is near.
 */
function placeRound(b: Brain, v: AiView, out: { x: number; z: number }): number | null {
  const near = b.siegeNear;
  if (!near) return null;
  if (b.siegeSlot === undefined) {
    const side = b.eid % 2 === 0 ? 1 : -1;
    b.siegeSlot = side * (0.25 + v.rng.next() * (SLOT_SPREAD - 0.25));
  }
  return Math.atan2(near.z - out.z, near.x - out.x) + b.siegeSlot;
}
