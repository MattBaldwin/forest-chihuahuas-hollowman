/**
 * The camera in a fight (#484): it stands still to the player, one distance, one shoulder, one height,
 * and turns only as the player drags it. The one exception is here: one they fight is about to leave the
 * picture, and it comes round once, slowly, until they stand inside it again, and no further. What is in
 * between (trees, other enemies) fades; the camera does not go round it.
 *
 * Among several it does not go from one to the next: whoever stands still, or only strikes, keeps the
 * picture for as long as anybody in reach is in it (the others have an arrow at its edge). It turns when
 * nobody is, for the one they strike at, or while they walk; always for one foe until that one is inside,
 * and then it rests. (Each new one who struck took the view round: 1,150 degrees in half a minute.)
 *
 * Allocates nothing: numbers that change live in typed arrays (see `ThirdPersonCamera.thin`).
 */
import { clamp, wrapAngle } from '@fch/shared';
import { acrossScreen, type FramingView } from './fight-framing';

/**
 * Within a tenth of the picture's width of its edge, and on the way out, it comes round, until they are
 * 15 % of it inside (NDC): never to the middle. Past `GONE` they are out of it.
 */
const LEAVES = 0.8;
const WELL_IN = 0.7;
const GONE = 1.1;
/** No faster than this (rad/s), and so long to get there and to stop (s). */
const SLOW = (60 * Math.PI) / 180;
/** ... but for one wholly out of the picture, whom the player walked past (rad/s). */
const FIND = (80 * Math.PI) / 180;
const SOFT = 0.15;
/** In a dodge it looks so far ahead (s): by then they stand somewhere else to the player. */
const LEAD = 0.15;
/** One beside or behind the player by more than this (rad) is not turned to unless they trade blows. */
const BESIDE = (100 * Math.PI) / 180;
/**
 * In a dodge the camera comes after the player at this rate (1/s), not with them, and up to them again
 * at `UP_TO` once it is over: one move, not out and back. Going with them, it lost the one they fight in
 * 0.1 s, and no turn at `SLOW` could bring them back in time.
 */
const AFTER = 10;
const UP_TO = 4;
/** Further than this in one picture (m) is no step. */
const LEAPT = 2;
/** After a drag the view is the player's for so long (s). */
const THEIRS = 1.5;
/** It looks for the place in so many halvings. */
const SEARCH = 8;
/** Nearer than this (m) the way to them says nothing. */
const TOUCHES = 0.35;
/** No more than so many are looked at, and none further off than this (m). */
const MOST = 16;
const NEAR = 4;
/** One in the picture and nearer than this (m) is enough for it to stay. */
const REACH = 3;
/** After a turn it stays so long (s), unless nobody is in the picture, or it is the same one again. */
const RESTS = 2.5;
/** What is known of each: x, z (m), how much they count, who they are, whether the player strikes at them. */
const EACH = 5;
const NOBODY = NaN;

export class FightStill {
  /**
   * [0]: how fast it turns (rad/s), [1]: for how long yet the view is the player's (s), [2]: how long it
   * rests yet (s), [3]: whom it turned for last.
   */
  private readonly now = new Float64Array([0, 0, 0, NOBODY]);
  private readonly who = new Float64Array(MOST * EACH);
  /** Of each: how far to the right of the look (rad), and how far off (m). */
  private readonly seen = new Float64Array(MOST * 2);
  private count = 0;
  private turning = false;
  /** Where the camera's own player is: behind the drawn one in a dodge. What to frame. */
  readonly focus = { x: 0, y: 0, z: 0 };
  /** [0], [1]: how far it is behind them (m: x, z), [2], [3]: where they were drawn last, [4]: whether. */
  private readonly lag = new Float64Array(5);

  /** The player is drawn at `at`; `dodging`: in a dodge in a fight. Returns what the camera goes round. */
  follow(at: Readonly<{ x: number; y: number; z: number }>, dodging: boolean, dt: number) {
    const { lag, focus } = this;
    const dx = at.x - lag[2]!;
    const dz = at.z - lag[3]!;
    if (dt > 0) {
      const k = Math.exp(-(dodging ? AFTER : UP_TO) * dt);
      const more = dodging && lag[4] === 1 ? (1 - k) / (AFTER * dt) : 0;
      lag[0] = lag[0]! * k + dx * more;
      lag[1] = lag[1]! * k + dz * more;
      if (dx * dx + dz * dz > LEAPT * LEAPT) lag[0] = lag[1] = 0;
      lag[2] = at.x;
      lag[3] = at.z;
      lag[4] = 1;
    }
    focus.x = at.x - lag[0]!;
    focus.y = at.y;
    focus.z = at.z - lag[1]!;
    return focus;
  }

  /** The player turned the view. */
  yield(): void {
    this.now[1] = THEIRS;
  }

  /** Begin a picture: nobody is there yet. */
  begin(): void {
    this.count = 0;
  }

  /**
   * One they fight, (x, z) from the player. `counts`: who comes first: whoever winds up at them (2), then
   * whom the player trades blows with (1). Below 0: one who stands by: in the picture he is enough
   * for it to stay, and it turns for him only with somebody else fighting them, and nobody to be seen.
   * `id`: who that is; `struck`: the player strikes at them now.
   */
  see(x: number, z: number, counts: number, id: number = -1 - this.count, struck = false): void {
    if (this.count >= MOST || x * x + z * z > NEAR * NEAR) return;
    const k = EACH * this.count++;
    this.who[k] = x;
    this.who[k + 1] = z;
    this.who[k + 2] = counts;
    this.who[k + 3] = id;
    this.who[k + 4] = struck ? 1 : 0;
  }

  /**
   * How far to turn the look this picture (rad, to the left positive). (vx, vz): how fast the player goes in
   * a dodge (m/s; else 0): by its end they are somewhere else, and so is everybody round them. `walks`:
   * the player is going somewhere.
   */
  turn(
    view: Readonly<FramingView>,
    yaw: number,
    vx: number,
    vz: number,
    dt: number,
    walks = false,
  ): number {
    const { now, who, seen } = this;
    if (dt <= 0) return 0;
    now[1] = Math.max(0, now[1]! - dt);
    now[2] = Math.max(0, now[2]! - dt);
    const goes = walks || vx !== 0 || vz !== 0;
    let left = 0;
    let most = SLOW;
    if (this.count === 0 || now[1] > 0) this.turning = false;
    else {
      let anybody = false;
      let goal = -1;
      for (let i = 0; i < this.count; i++) {
        const dx = who[EACH * i]! - vx * LEAD;
        const dz = who[EACH * i + 1]! - vz * LEAD;
        const far = Math.sqrt(dx * dx + dz * dz);
        seen[2 * i] = wrapAngle(
          Math.atan2(
            Math.cos(yaw) * dx - Math.sin(yaw) * dz,
            -Math.sin(yaw) * dx - Math.cos(yaw) * dz,
          ),
        );
        seen[2 * i + 1] = far;
        if (far >= TOUCHES && far <= REACH && this.inside(view, i, 0)) anybody = true;
        if (this.turning && who[EACH * i + 3] === now[3]) goal = i;
      }
      if (goal < 0) {
        this.turning = false;
        for (let i = 0; i < this.count; i++) {
          if (!this.wants(view, i, anybody, goes)) continue;
          if (goal < 0 || this.before(i, goal, goes)) goal = i;
        }
        if (goal >= 0) {
          this.turning = true;
          now[3] = who[EACH * goal + 3]!;
        }
      }
      if (goal >= 0) {
        left = this.needs(view, goal);
        const x = acrossScreen(view, seen[2 * goal + 1]!, seen[2 * goal]!);
        // (Quicker only for one the player walked past; standing there, no turn is that urgent.)
        if (goes && vx === 0 && vz === 0 && Math.abs(x) > GONE) most = FIND;
        if (left === 0) {
          this.turning = false;
          now[2] = RESTS;
        }
      }
    }
    const push = SLOW / SOFT;
    // No faster than it can still stop from.
    const want = Math.sign(left) * Math.min(most, Math.sqrt(2 * push * Math.abs(left)));
    now[0] = now[0]! + clamp(want - now[0]!, -push * dt, push * dt);
    return now[0] * dt;
  }

  /** Whether that one is in the picture, and not about to leave it, once the look has turned `left` (rad). */
  private inside(view: Readonly<FramingView>, i: number, left: number): boolean {
    const aside = wrapAngle(this.seen[2 * i]! + left);
    return (
      Math.abs(aside) <= Math.PI / 2 &&
      Math.abs(acrossScreen(view, this.seen[2 * i + 1]!, aside)) <= LEAVES
    );
  }

  /** Whether anybody fights them at all. */
  private fights(): boolean {
    for (let i = 0; i < this.count; i++) if (this.who[EACH * i + 2]! >= 0) return true;
    return false;
  }

  /** How far it has to turn for that one to be well inside (rad). */
  private needs(view: Readonly<FramingView>, i: number): number {
    const aside = this.seen[2 * i]!;
    const far = this.seen[2 * i + 1]!;
    return clamp(0, this.edge(view, far, -1) - aside, this.edge(view, far, 1) - aside);
  }

  /** Whether the look is to turn for that one. `anybody`: one in reach is in the picture. */
  private wants(view: Readonly<FramingView>, i: number, anybody: boolean, goes: boolean): boolean {
    const { now, who, seen } = this;
    const k = EACH * i;
    if (seen[2 * i + 1]! < TOUCHES || this.inside(view, i, 0)) return false;
    if (who[k + 2]! % 2 === 0 && Math.abs(seen[2 * i]!) > BESIDE) return false;
    // (One who only stands by: if somebody fights them, and he is the nearest way to have one in the picture.)
    if (who[k + 2]! < 0) return !anybody && !goes && this.fights();
    if (!anybody) return true;
    if (!goes && who[k + 4] === 0) return false;
    if (now[2]! > 0 && who[k + 3] !== now[3]) return false;
    // Not at the cost of one who counts as much.
    const left = this.needs(view, i);
    for (let o = 0; o < this.count; o++)
      if (
        who[EACH * o + 2]! >= who[k + 2]! &&
        this.inside(view, o, 0) &&
        !this.inside(view, o, left)
      )
        return who[k + 4] === 1;
    return true;
  }

  /**
   * Whether `a` comes before `b`: whom the player strikes at, who counts more, then the shorter way. Standing
   * there the shorter way goes first: else it went right round to whoever struck, and back for the next.
   */
  private before(a: number, b: number, goes: boolean): boolean {
    const { who, seen } = this;
    const first = who[EACH * a + 4]! - who[EACH * b + 4]!;
    if (first !== 0) return first > 0;
    const more = who[EACH * a + 2]! - who[EACH * b + 2]!;
    if (goes && more !== 0) return more > 0;
    return Math.abs(seen[2 * a]!) < Math.abs(seen[2 * b]!);
  }

  /** How far to a side of the look (rad) one `far` off is just well inside the picture on that `side`. */
  private edge(view: Readonly<FramingView>, far: number, side: 1 | -1): number {
    let well = 0;
    let out = Math.PI / 2;
    for (let i = 0; i < SEARCH; i++) {
      const mid = (well + out) / 2;
      if (acrossScreen(view, far, side * mid) * side <= WELL_IN) well = mid;
      else out = mid;
    }
    return side * well;
  }
}
