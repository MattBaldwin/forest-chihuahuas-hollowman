/**
 * Keeping the one the player fights on the screen (#310). A dodge carries the player well past the
 * edge of an upright phone's narrow view, just when they most need to see who they dodged. The view
 * turns after the target, only as far as it takes to keep it well inside the picture, and gives way
 * to the player: dragging the view hands it over until the next dodge or swing.
 */
import { clamp } from '@fch/shared';

/** The target is kept this far inside the picture's half width (NDC): the body is wide itself. */
export const KEEP_WITHIN = 0.55;
/** The turn is a critically damped spring this stiff (1/s), and no faster than this (rad/s). */
const STIFF = 13;
const FASTEST = 5;
/** It aims for where the player will be this much later (s): the time such a spring trails by. */
const AHEAD = 2 / STIFF;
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

export class FightFraming {
  /** [0]: how fast the view turns now (rad/s). In a typed array: see `ThirdPersonCamera.thin`. */
  private readonly rate = new Float64Array(1);
  private yielded = false;
  /** The player dodged round them, and has yet to face them again. */
  private past = false;

  /** The player turned the view: it is theirs until `take`. */
  yield(): void {
    this.yielded = true;
    this.rate[0] = 0;
  }

  /** The player dodges or strikes: the view may help again. `past`: the dodge goes round them. */
  take(past = false): void {
    this.yielded = false;
    this.past = past;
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
    if (foe) {
      const dx = foe.x - at.x - vx * AHEAD;
      const dz = foe.z - at.z - vz * AHEAD;
      const right = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
      const ahead = -Math.sin(yaw) * dx - Math.cos(yaw) * dz;
      const aside = Math.atan2(right, ahead);
      left = turnToSee(view, Math.sqrt(dx * dx + dz * dz), aside);
      // The guard follows the look: turned only as far as the picture needs, it is taken beside them.
      if (this.past) {
        const over = Math.abs(aside) - FACED * 0.7;
        if (Math.abs(aside) > FACED) left = -Math.sign(aside) * Math.max(over, Math.abs(left));
        else if (vx * vx + vz * vz < 1) this.past = false;
      }
    }
    // The spring's exact answer after `dt`, so it looks the same at any frame rate.
    const pull = this.rate[0]! - STIFF * left;
    const fade = Math.exp(-STIFF * dt);
    const turned = left - (left - pull * dt) * fade;
    this.rate[0] = (this.rate[0]! - STIFF * pull * dt) * fade;
    if (left === 0 && Math.abs(this.rate[0]) < 1e-3) this.rate[0] = 0;
    return clamp(turned, -FASTEST * dt, FASTEST * dt);
  }
}
