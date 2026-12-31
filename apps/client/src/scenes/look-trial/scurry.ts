import { MathUtils, Quaternion, Vector3 } from 'three';

const UP = new Vector3(0, 1, 0);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** How far a foot may stand from under its hip (metres), upright and crouched: then it is lifted. */
const FAR = [0.47, 0.4] as const;
/** A step's length in time (seconds): as a rule, and with the body getting away from the other foot. */
const USUAL = 0.17;
const QUICK = 0.1;
/** And one that was under way when the turn began, from then on. */
const ENDS = 0.066;
/** How much faster a foot gets away from its hip while the hips turn. */
const ROUND = 1.7;
/** A step home takes longer, if it is far: at most so. */
const LONGEST = 0.22;
/** A clip has lifted its foot once that is so high. */
const LIFTED = 0.02;
/** One that much higher than the other is well on its way. */
const WELL = 0.04;
/** Where a foot comes down: out to its own side of the middle, and ahead (seconds of the way to go). */
const ASIDE = 0.115;
const AHEAD = 0.13;
/** Feet pass no nearer to each other than this (metres). */
const PASS = 0.2;
/** Not even at full stretch: nearer, the calves touch. */
const NARROW = 0.13;
/** Nor does one come down nearer than this to the other's side. */
const BESIDE = 0.19;
/** Nor so far from it that the legs split. */
const SPLIT = 0.56;
/**
 * At a jog, faster than this (m/s), a foot home in the air and one left standing can wait for each
 * other for good. So with the turn over for this long (seconds) the clips have their feet back
 * wherever in a step those are, if no further from them than this (metres).
 */
const JOGS = 2.2;
const ENOUGH = 0.6;
const NEAR = 0.5;
/** And after this long whatever is left, at a jog and slower. */
const LONG = [1, 2] as const;
/**
 * It goes on in steps of time no longer than this (seconds), however slow the pictures come. A foot
 * down between two of them lifts the other one at once: at 15 a second, a run left its feet behind.
 */
const FINE = 1 / 60;
/** Going home, upright and crouched: a stride. */
const WIDE = [0.9, 0.74] as const;
/** Nor further than this from under its hip. */
const REACH = 0.28;
const AT_MOST = 0.34;

/** What it needs of a foot, and what it gives back. Places are the ankle's, in the world. */
export interface Runner {
  /** The clip's: its ankle, which way that points, how high its sole is over the ground. */
  ankle: Vector3;
  heading: number;
  high: number;
  /** As drawn last, and now. */
  drawn: Vector3;
  way: number;
  /** Where its hip is over the ground now. */
  over: Vector3;
}

interface Step {
  /** Seconds since it was lifted, or -1 on the ground; how long it takes, and no less; from where, and which way. */
  t: number;
  lasts: number;
  least: number;
  from: Vector3;
  way: number;
  /** Seconds since it came down. */
  stood: number;
  /** Whether it goes home, to its clip's own foot; and whether it is there. */
  home: boolean;
  there: boolean;
  /** How far it was held aside of the other leg on its way. */
  push: Vector3;
}

/**
 * A hard turn while moving (#326). The clips' feet go on in their own time and would come down where
 * the body used to be going. So for as long as the turn lasts the feet leave their clips: many short
 * quick steps, one foot at a time and never both off the ground, each coming down ahead of its own
 * hip on the new way. The turn done, each goes home, to wherever its clip has its foot by then, on
 * the ground or in the air; and once both are there the clips have them again.
 */
export class Scurry {
  on = false;
  private readonly steps: [Step, Step] = [rest(), rest()];
  private calm = 0;
  private last = 1;

  begin(feet: readonly [Runner, Runner], up: readonly [boolean, boolean], left: boolean): void {
    this.on = this.fresh = true;
    this.calm = 0;
    // Caught with both feet up, it goes on with the one well up, or else on the side it turns to.
    const rises = feet[1].high - feet[0].high;
    const higher = Math.abs(rises) > WELL ? rises > 0 : !left;
    const lifts = up[0] && up[1] ? Number(higher) : up.indexOf(true);
    feet.forEach((f, i) => {
      const s = this.steps[i]!;
      s.t = -1;
      s.there = false;
      s.stood = 1;
      s.from.copy(f.drawn);
      s.way = f.way;
      if (i === lifts) {
        this.lift(f, i, QUICK);
        // (It has been in the air for a while already.)
        s.least = ENDS;
      }
    });
  }

  end(): void {
    this.on = false;
  }

  /** The leg in the air was held further out than this knew. */
  push(i: number, x: number, z: number): void {
    this.steps[i]!.push.x += x;
    this.steps[i]!.push.z += z;
  }

  inAir(i: number): boolean {
    return this.steps[i]!.t >= 0;
  }

  private lift(f: Runner, i: number, lasts: number): void {
    const s = this.steps[i]!;
    s.t = 0;
    s.lasts = lasts;
    s.least = QUICK;
    s.from.copy(f.drawn);
    s.way = f.way;
    s.push.set(0, 0, 0);
    s.home = s.there = false;
    this.last = i;
  }

  /** Where each foot's clip and hip were a frame ago, and the heading. */
  private readonly before = [0, 1].map(() => ({
    ankle: new Vector3(),
    over: new Vector3(),
    heading: 0,
    high: 0,
  }));
  private wayBefore = 0;
  private fresh = true;

  /** One frame, as `step` has it. */
  run(
    feet: readonly [Runner, Runner],
    dt: number,
    way: number,
    spin: number,
    lag: number,
    vx: number,
    vz: number,
    low: number,
  ): boolean {
    const parts = this.fresh ? 1 : Math.max(1, Math.ceil(dt / FINE - 1e-3));
    const now = feet.map((f) => ({
      ankle: f.ankle.clone(),
      over: f.over.clone(),
      heading: f.heading,
      high: f.high,
    }));
    const turned = wrap(way - this.wayBefore);
    let done = false;
    for (let n = 1; n <= parts && !done; n++) {
      const k = n / parts;
      if (parts > 1)
        feet.forEach((f, i) => {
          const [a, b] = [this.before[i]!, now[i]!];
          f.ankle.lerpVectors(a.ankle, b.ankle, k);
          f.over.lerpVectors(a.over, b.over, k);
          f.heading = a.heading + wrap(b.heading - a.heading) * k;
          f.high = MathUtils.lerp(a.high, b.high, k);
        });
      const to = parts > 1 ? this.wayBefore + turned * k : way;
      done = this.step(feet, dt / parts, to, spin, lag, vx, vz, low);
    }
    feet.forEach((f, i) => {
      const b = now[i]!;
      f.ankle.copy(b.ankle);
      f.over.copy(b.over);
      f.heading = b.heading;
      f.high = b.high;
      const was = this.before[i]!;
      was.ankle.copy(b.ankle);
      was.over.copy(b.over);
      was.heading = b.heading;
      was.high = b.high;
      if (!done || !this.steps[i]!.there) return;
      // (It was home before the frame was over, and is so at the end of it.)
      f.drawn.set(f.ankle.x, Math.max(0, f.high), f.ankle.z);
      f.way = f.heading;
    });
    this.wayBefore = way;
    this.fresh = false;
    return done;
  }

  /**
   * One step of time. `way`: the heading to go to; `spin`: how fast that turns; `lag`: how
   * far the hips are behind it; `vx`, `vz`: the speed the
   * body goes at. `low`: how far down in a crouch. Says whether the clips may have their feet back.
   */
  private step(
    feet: readonly [Runner, Runner],
    dt: number,
    way: number,
    spin: number,
    lag: number,
    vx: number,
    vz: number,
    low: number,
  ): boolean {
    const far = MathUtils.lerp(FAR[0], FAR[1], low);
    const speed = Math.hypot(vx, vz);
    this.calm = Math.abs(spin) < 0.5 && Math.abs(lag) < 0.5 ? this.calm + dt : 0;
    const homeward = this.calm > 0.03;
    const gone = (f: Runner) => Math.hypot(f.drawn.x - f.over.x, f.drawn.z - f.over.z);
    /** How far ahead of its hip something of a foot's is, on the way the body goes. */
    const ahead = (f: Runner, at: Vector3) =>
      speed < 0.1 ? 0 : ((at.x - f.over.x) * vx + (at.z - f.over.z) * vz) / speed;
    /** How far ahead of its clip's a foot is: the clip comes after it, but it has to catch up. */
    const leads = (f: Runner) => ahead(f, f.drawn) - ahead(f, f.ankle);
    // One that is home in the air comes down with its clip, and stands; and while the other one is in
    // the air or left behind, it isn't lifted again.
    this.steps.forEach((s, i) => {
      const other = this.steps[1 - i]!;
      const waits = other.t >= 0 || (!other.there && leads(feet[1 - i]!) < -0.2);
      if (s.there && (!homeward || waits || feet[i]!.high <= LIFTED)) s.there = false;
    });
    const up = (i: number) => {
      const s = this.steps[i]!;
      return s.t >= 0 || (s.there && feet[i]!.high > LIFTED);
    };
    if (!up(0) && !up(1)) {
      const i = homeward
        ? this.homes(feet, speed, far, gone, ahead, leads)
        : this.next(feet, way, far, gone, ahead);
      if (i >= 0) {
        const other = feet[1 - i]!;
        const s = this.steps[i]!;
        const left = far - gone(other);
        this.lift(
          feet[i]!,
          i,
          MathUtils.clamp(left / (Math.max(speed, 0.5) * ROUND), QUICK, USUAL),
        );
        s.home = homeward;
        if (homeward) {
          const f = feet[i]!;
          const way = Math.hypot(f.ankle.x - f.drawn.x, f.ankle.z - f.drawn.z);
          s.lasts = MathUtils.clamp(way / 3, QUICK, LONGEST);
        }
      }
    }
    feet.forEach((f, i) => this.place(f, i, feet[1 - i]!, dt, way, vx, vz, far, low));
    const jogs = speed > JOGS;
    if (this.calm > LONG[jogs ? 0 : 1]) return true;
    // Or it stands, as its clip does, a little further on: that will lift it from there. (And at a
    // jog there is an end to the waiting.)
    return feet.every((f, i) => {
      const s = this.steps[i]!;
      if (s.there || !homeward) return s.there;
      const off = Math.hypot(f.drawn.x - f.ankle.x, f.drawn.z - f.ankle.z);
      const turned = Math.abs(wrap(f.way - f.heading));
      if (jogs && this.calm > ENOUGH && off < NEAR && turned < 0.45) return true;
      return s.t < 0 && f.high <= LIFTED && leads(f) > -0.08 && off < 0.4 && turned < 0.45;
    });
  }

  /** In the turn: the one that has most to make good, of distance and of heading; in turn, if it's close. */
  private next(
    feet: readonly [Runner, Runner],
    way: number,
    far: number,
    gone: (f: Runner) => number,
    ahead: (f: Runner, at: Vector3) => number,
  ): number {
    const [a, b] = feet.map(
      (f, i) =>
        Math.max(-ahead(f, f.drawn), gone(f) - 0.2) / far +
        0.6 * Math.abs(wrap(way - f.way)) +
        (i === this.last ? -0.35 : 0) +
        (this.steps[i]!.stood < 0.05 ? -1 : 0),
    ) as [number, number];
    return a > b ? 0 : 1;
  }

  /** The turn done: which one goes home now, or -1. */
  private homes(
    feet: readonly [Runner, Runner],
    speed: number,
    far: number,
    gone: (f: Runner) => number,
    ahead: (f: Runner, at: Vector3) => number,
    leads: (f: Runner) => number,
  ): number {
    const rank = feet.map((f, i) => {
      if (this.steps[i]!.there) return -1;
      const turned = Math.abs(wrap(f.way - f.heading));
      if (gone(f) < far * 0.9 && leads(f) > -0.08 && turned < 0.45) return -1;
      const strained = gone(f) > far * 0.8 ? 2 : 0;
      // First to one that stands, if that is still well under the body: the other one's clip may have
      // it in the air already, but it can't follow till this one is down.
      if (f.high > LIFTED) return 1 + strained;
      return ahead(f, f.ankle) > speed * QUICK - 0.1 ? 2 + strained : strained - 1;
    });
    const i = rank[0]! > rank[1]! ? 0 : 1;
    return rank[i]! > 0 ? i : -1;
  }

  private place(
    f: Runner,
    i: number,
    other: Runner,
    dt: number,
    way: number,
    vx: number,
    vz: number,
    far: number,
    low: number,
  ): void {
    const s = this.steps[i]!;
    if (s.there) {
      f.drawn.set(f.ankle.x, Math.max(0, f.high), f.ankle.z);
      f.way = f.heading;
      return;
    }
    if (s.t < 0) {
      s.stood += dt;
      f.drawn.y = 0;
      return;
    }
    s.t += dt;
    // The other foot is being left: down with this one.
    const strain = Math.hypot(other.drawn.x - other.over.x, other.drawn.z - other.over.z);
    if (strain > far * (s.home ? 0.88 : 0.8))
      s.lasts = Math.max(s.least, Math.min(s.lasts, s.t + 0.034));
    const k = Math.min(1, s.t / s.lasts);
    const left = Math.max(0, s.lasts - s.t);
    const own = i ? -1 : 1;
    // Beside the hips (whichever way they have got to), as they will be once it is down.
    const midX = (f.over.x + other.over.x) / 2;
    const midZ = (f.over.z + other.over.z) / 2;
    const aside = own * MathUtils.lerp(ASIDE, ASIDE + 0.03, low);
    goal.set(
      midX + vx * (left + AHEAD) + Math.cos(way) * aside,
      0,
      midZ + vz * (left + AHEAD) - Math.sin(way) * aside,
    );
    // Within easy reach of its own hip, wherever that will be; and to its own side of the foot that
    // stands, though that costs some of the ease: legs don't cross.
    const [hx, hz] = [f.over.x + vx * left, f.over.z + vz * left];
    within(goal, hx, hz, REACH);
    const [sx, sz] = [Math.cos(way) * own, -Math.sin(way) * own];
    within(goal, other.drawn.x, other.drawn.z, SPLIT);
    const beside = (goal.x - other.drawn.x) * sx + (goal.z - other.drawn.z) * sz;
    if (beside < BESIDE) {
      goal.x += sx * (BESIDE - beside);
      goal.z += sz * (BESIDE - beside);
      within(goal, hx, hz, AT_MOST);
    }
    let short = false;
    if (s.home) {
      goal.copy(f.ankle);
      // Its clip may be far ahead yet of a foot that was left behind: then it only goes part of the way.
      const wide = MathUtils.lerp(WIDE[0], WIDE[1], low);
      short = Math.hypot(goal.x - other.drawn.x, goal.z - other.drawn.z) > wide;
      within(goal, other.drawn.x, other.drawn.z, wide);
    }
    // (A foot left behind leaves at once: eased in as gently as it lands, it would trail.)
    const go = MathUtils.smootherstep(s.home ? k : k ** 0.7, 0.02, 0.98);
    at.lerpVectors(s.from, goal, go).add(s.push);
    // Round the foot that stands, not over it.
    const x = at.x - other.drawn.x;
    const z = at.z - other.drawn.z;
    const near = Math.hypot(x, z);
    // (Home is where its clip has it, however near.)
    const pass = PASS * (s.home ? 1 - k ** 4 : 1);
    if (near < pass) {
      const out = near > 0.02 ? 1 / near : 0;
      const [ox, oz] = out ? [x * out, z * out] : [Math.cos(way) * own, -Math.sin(way) * own];
      at.x += ox * (pass - near);
      at.z += oz * (pass - near);
    }
    if (!s.home) {
      within(at, hx, hz, AT_MOST + 0.04 + (1 - k));
      const [gx, gz] = [at.x - other.drawn.x, at.z - other.drawn.z];
      const gap = Math.max(0.02, Math.hypot(gx, gz));
      if (gap < NARROW) {
        at.x = other.drawn.x + (gx / gap) * NARROW;
        at.z = other.drawn.z + (gz / gap) * NARROW;
      }
    }
    f.drawn.x = at.x;
    f.drawn.z = at.z;
    f.way = s.way + wrap((s.home ? f.heading : way) - s.way) * go;
    f.drawn.y = Math.sin(Math.PI * k) * (0.045 + 0.05 * Math.min(0.5, s.from.distanceTo(goal)));
    if (s.home) f.drawn.y += Math.max(0, f.high) * go;
    if (k < 1) return;
    s.t = -1;
    s.stood = 0;
    f.drawn.y = 0;
    if (!s.home || short) return;
    s.there = true;
    f.drawn.set(f.ankle.x, Math.max(0, f.high), f.ankle.z);
  }
}

/** Draws a place in to no more than `most` from (x, z). */
function within(p: Vector3, x: number, z: number, most: number): void {
  const much = Math.min(1, most / Math.max(1e-6, Math.hypot(p.x - x, p.z - z)));
  p.x = x + (p.x - x) * much;
  p.z = z + (p.z - z) * much;
}

function rest(): Step {
  return {
    t: -1,
    lasts: USUAL,
    least: QUICK,
    from: new Vector3(),
    way: 0,
    stood: 1,
    home: false,
    there: false,
    push: new Vector3(),
  };
}

/** Lays a sole level: its foot's turn `q`, with the line from heel to ball brought to the horizontal by `much`. */
export function level(q: Quaternion, heel: Vector3, ball: Vector3, much: number): void {
  along.subVectors(ball, heel).applyQuaternion(q);
  const flat = Math.hypot(along.x, along.z);
  if (flat < 1e-6) return;
  const nod = Math.atan2(along.y, flat);
  q.premultiply(tilt.setFromAxisAngle(axis.crossVectors(along, UP).normalize(), -nod * much));
}

const goal = new Vector3();
const at = new Vector3();
const along = new Vector3();
const axis = new Vector3();
const tilt = new Quaternion();
