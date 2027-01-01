/**
 * The camera in a fight (#484): it stands still to the player, one distance, one shoulder, one height,
 * and turns only as the player drags it. The one exception is here: one they fight is about to leave the
 * picture, and it comes round once, slowly, until they stand inside it again, and no further. What is in
 * between (trees, other enemies) fades; the camera does not go round it.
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
const MOST = 6;
const NEAR = 4;

export class FightStill {
  /** [0]: how fast it turns (rad/s), [1]: for how long yet the view is the player's (s). */
  private readonly now = new Float64Array(2);
  /** Of each: where from the player they are (m: x, z), how much they count. */
  private readonly who = new Float64Array(MOST * 3);
  private count = 0;
  private turning = false;
  /** [0], [1]: how far it may turn at the least and the most for all of them to stand inside (rad). */
  private readonly span = new Float64Array(2);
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
   * One they fight, (x, z) from the player. `counts`: who comes first if they do not all fit: whoever
   * winds up at them (2), then whom the player trades blows with (1).
   */
  see(x: number, z: number, counts: number): void {
    if (this.count >= MOST || x * x + z * z > NEAR * NEAR) return;
    const k = 3 * this.count++;
    this.who[k] = x;
    this.who[k + 1] = z;
    this.who[k + 2] = counts;
  }

  /**
   * How far to turn the look this picture (rad, to the left positive). (vx, vz): how fast the player goes in
   * a dodge (m/s; else 0): by its end they are somewhere else, and so is everybody round them.
   */
  turn(view: Readonly<FramingView>, yaw: number, vx: number, vz: number, dt: number): number {
    const { now, who, span } = this;
    if (dt <= 0) return 0;
    now[1] = Math.max(0, now[1]! - dt);
    let left = 0;
    let most = SLOW;
    if (this.count === 0 || now[1] > 0) this.turning = false;
    else {
      const ax = vx * LEAD;
      const az = vz * LEAD;
      // Who counts most has their place first; the others as far as that leaves room.
      span[0] = -Math.PI;
      span[1] = Math.PI;
      let leaves = false;
      let gone = false;
      for (let rank = 0; rank < this.count; rank++) {
        let k = 0;
        for (let i = 3; i < 3 * this.count; i += 3) if (who[i + 2]! > who[k + 2]!) k = i;
        const counts = who[k + 2]!;
        who[k + 2] = -Infinity;
        const dx = who[k]! - ax;
        const dz = who[k + 1]! - az;
        const far = Math.sqrt(dx * dx + dz * dz);
        if (far < TOUCHES) continue;
        // To the right of the look (rad).
        const aside = wrapAngle(
          Math.atan2(
            Math.cos(yaw) * dx - Math.sin(yaw) * dz,
            -Math.sin(yaw) * dx - Math.cos(yaw) * dz,
          ),
        );
        if (counts % 2 === 0 && Math.abs(aside) > BESIDE) continue;
        const x = acrossScreen(view, far, aside);
        if (Math.abs(x) > LEAVES || Math.abs(aside) > Math.PI / 2) leaves = true;
        if (rank === 0) gone = Math.abs(x) > GONE && vx === 0 && vz === 0;
        const least = this.edge(view, far, -1) - aside;
        const last = this.edge(view, far, 1) - aside;
        const a = Math.max(span[0]!, least);
        const b = Math.min(span[1]!, last);
        if (a <= b) {
          span[0] = a;
          span[1] = b;
        } else if (rank > 0) {
          // No room for both: as near as the first ones allow.
          if (least > span[1]!) span[0] = span[1]!;
          else span[1] = span[0]!;
        }
      }
      if (leaves) this.turning = true;
      if (this.turning) left = clamp(0, span[0]!, span[1]!);
      most = gone ? FIND : SLOW;
      if (left === 0 && !leaves) this.turning = false;
    }
    const push = SLOW / SOFT;
    // No faster than it can still stop from.
    const want = Math.sign(left) * Math.min(most, Math.sqrt(2 * push * Math.abs(left)));
    now[0] = now[0]! + clamp(want - now[0]!, -push * dt, push * dt);
    return now[0] * dt;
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
