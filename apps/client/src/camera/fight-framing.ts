/**
 * Keeping the one the player fights on the screen (#310). A dodge carries the player well past the
 * edge of an upright phone's narrow view, just when they most need to see who they dodged. The view
 * turns after the target, only as far as it takes to keep it well inside the picture, and gives way
 * to the player: dragging the view hands it over until the next dodge or swing.
 */
import { clamp } from '@fch/shared';

/** The target is kept this far inside the picture's half width (NDC): the body is wide itself. */
export const KEEP_WITHIN = 0.55;
/**
 * The view turns this fast at most (rad/s: 120 degrees a second, about what an eye follows without
 * discomfort), and takes this long to get there and to stop again (s).
 */
export const EASY = (120 * Math.PI) / 180;
const RAMP = 0.13;
/** Someone about to leave the screen comes first: up to this fast (rad/s: 200 degrees a second). */
export const FASTEST = (200 * Math.PI) / 180;
/**
 * Where that begins and is whole: how far out they would soon be if it only turned at ease, in half
 * widths (NDC). Held sideways, a phone's view is wide enough that it never comes to that.
 */
const LEAVING = [0.75, 0.9] as const;
/** It aims for where the player will be this much later (s). */
const AHEAD = 0.2;
/** The search for the turn goes in strides of this (rad), then halves the last one this often. */
const STRIDE = 0.1;
const SEARCH = 7;

/** Gone round someone, the view turns on until they are this near straight ahead (rad). */
const FACED = (20 * Math.PI) / 180;

/** What the turn needs of the view (`ThirdPersonCamera.framing`), in metres and NDC. */
export interface FramingView {
  /** From the camera to the player along the look, and the camera's place to the player's right. */
  depth: number;
  side: number;
  /** Tangent of half the horizontal field of view. */
  halfWidth: number;
  /** The optical centre's NDC offset. */
  lens: number;
}

export interface FramingAt {
  readonly x: number;
  readonly z: number;
}

/** Where a target `far` off, `aside` to the right of the look (rad), is across the screen (NDC). */
export function acrossScreen(view: Readonly<FramingView>, far: number, aside: number): number {
  const depth = Math.max(0.3, view.depth + far * Math.cos(aside));
  return (far * Math.sin(aside) - view.side) / (depth * view.halfWidth) + view.lens;
}

const inPicture = (view: Readonly<FramingView>, far: number, aside: number): boolean =>
  Math.abs(acrossScreen(view, far, aside)) <= KEEP_WITHIN;

/** The smallest turn (rad, to the left positive) that brings a target well into the picture. */
function turnToSee(view: Readonly<FramingView>, far: number, aside: number): number {
  if (inPicture(view, far, aside)) return 0;
  for (let out = STRIDE; out < Math.PI; out += STRIDE)
    // Towards the middle first: the shorter way round, when both are as far.
    for (let k = 0; k < 2; k++) {
      const way = (aside > 0 ? -1 : 1) * (k === 0 ? 1 : -1);
      if (!inPicture(view, far, aside + way * out)) continue;
      let short = out - STRIDE;
      let enough = out;
      for (let i = 0; i < SEARCH; i++) {
        const mid = (short + enough) / 2;
        if (inPicture(view, far, aside + way * mid)) enough = mid;
        else short = mid;
      }
      return way * enough;
    }
  return 0;
}

/**
 * After a dodge round someone, two ways on trial (#310, `?dodgeview=`): `ONCE` comes round a little,
 * slowly; `ASKED` leaves the view alone while the player runs on, and comes round to the enemy when
 * they stop, turn back, strike or block.
 */
export type RoundView = 'ONCE' | 'ASKED';
/** `ONCE`: this fast and this far, in all (rad/s, rad). */
export const ONCE_RATE = (75 * Math.PI) / 180;
export const ONCE_MOST = (90 * Math.PI) / 180;
/** The view holds still through the lunge: until the feet come down (s). */
export const LUNGE = 0.3;

export class FightFraming {
  /** [0]: how fast the view turns now (rad/s). In a typed array: see `ThirdPersonCamera.thin`. */
  private readonly rate = new Float64Array(1);
  private yielded = false;
  /** The player dodged round them: 1 on their right (the view comes round to the left), or -1. */
  private round: 1 | -1 | 0 = 0;
  /** `ASKED`: the player has stopped, turned back, struck or blocked since. */
  private asked = false;
  /** [0]: how long ago that dodge began (s). [1]: how far the view has turned since (rad). */
  private readonly since = new Float64Array(2);

  /** The player asked their device for less motion: it comes round slowly, whichever way. */
  gentle = false;

  private readonly way: RoundView;

  constructor(way: RoundView = 'ASKED') {
    this.way = way;
  }

  /** The player turned the view: it is theirs until `take`. */
  yield(): void {
    this.yielded = true;
    this.rate[0] = 0;
  }

  /**
   * The player dodges or strikes: the view may help again. `round`: the dodge goes round them, by
   * their right (1) or left (-1).
   */
  take(round: 1 | -1 | 0 = 0): void {
    this.yielded = false;
    this.round = round;
    this.asked = false;
    this.since[0] = this.since[1] = 0;
  }

  /** The player has dodged round someone, and has done nothing else since. */
  get past(): boolean {
    return this.round !== 0;
  }

  /** They want the enemy back in view: they stopped, turned back, struck or blocked. */
  ask(): void {
    this.asked = true;
  }

  /** How far the view still has to come round (rad, to the left positive). */
  private comeRound(aside: number): number {
    if (this.since[0]! < LUNGE || (this.way === 'ASKED' && !this.asked)) return 0;
    if (Math.abs(aside) <= FACED) return 0;
    // To the one side only: never there and back in one dodge.
    let far = -aside * this.round;
    if (far < 0) far = Math.abs(aside) > Math.PI / 2 ? far + 2 * Math.PI : 0;
    far = Math.max(0, far - FACED * 0.7);
    if (this.way === 'ONCE') far = Math.max(0, Math.min(far, ONCE_MOST - Math.abs(this.since[1]!)));
    return far * this.round;
  }

  /**
   * How far to turn the look this frame (rad, positive to the left). `at` and (vx, vz): where the
   * player is and is going; `foe`: null when they fight nobody.
   */
  turn(
    view: Readonly<FramingView>,
    yaw: number,
    at: FramingAt,
    vx: number,
    vz: number,
    foe: FramingAt | null,
    dt: number,
  ): number {
    if (dt <= 0 || this.yielded) return 0;
    let left = 0;
    // As fast as it may go now: at ease, unless they are on their way off the screen.
    let most = EASY;
    if (foe) {
      const dx = foe.x - at.x - vx * AHEAD;
      const dz = foe.z - at.z - vz * AHEAD;
      const right = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
      const ahead = -Math.sin(yaw) * dx - Math.cos(yaw) * dz;
      const aside = Math.atan2(right, ahead);
      const far = Math.sqrt(dx * dx + dz * dz);
      if (this.round !== 0) {
        this.since[0] = this.since[0]! + dt;
        left = this.comeRound(aside);
        if (this.way === 'ONCE' || this.gentle) most = ONCE_RATE;
      } else {
        left = turnToSee(view, far, aside);
        // Where the easy turn alone would have them by then.
        const eased = Math.sign(aside) * Math.max(0, Math.abs(aside) - EASY * AHEAD);
        const out = Math.abs(acrossScreen(view, far, eased));
        most += (FASTEST - EASY) * clamp((out - LEAVING[0]) / (LEAVING[1] - LEAVING[0]), 0, 1);
      }
    }
    const push = most / RAMP;
    // No faster than it can still stop from, so it eases out as it eased in.
    const want = Math.sign(left) * Math.min(most, Math.sqrt(2 * push * Math.abs(left)) * 0.9);
    this.rate[0] = this.rate[0]! + clamp(want - this.rate[0]!, -push * dt, push * dt);
    if (left === 0 && Math.abs(this.rate[0]) < 1e-3) this.rate[0] = 0;
    this.since[1] = this.since[1]! + this.rate[0] * dt;
    return this.rate[0] * dt;
  }
}
