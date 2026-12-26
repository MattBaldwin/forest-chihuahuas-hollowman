/**
 * The stick through a dodge (#310). The game turns the view after the enemy a dodge goes round, and
 * the stick means "that way on the screen": held forward, it would turn with the view and lead the
 * player round and round them. So from the start of a dodge the stick keeps the way in the world it
 * had, until it is let go or pushed another way. Turning the view by hand still steers, as ever.
 */
import { wrapAngle } from '@fch/shared';

/** The stick moved this far (rad): the player means another way now. */
const MOVED = (22.5 * Math.PI) / 180;
/** Running on, the player leaves the way the dodge took by this much at most (rad). */
const BEND = (18 * Math.PI) / 180;

export class HeldPush {
  /** Whether the stick is still held the way it was as the dodge began. */
  held = false;
  /** Whether it is still pushed onward: not let go, nor pulled back. */
  onward = false;
  /** Where the stick pointed then (rad, clockwise from forward). */
  private stick = 0;
  /** How far the game has turned the view since (rad, to the left positive). */
  private turned = 0;

  /**
   * A dodge begins with the stick at (x, y), and goes `bent` (rad, to the right positive) off the
   * way it points. A stick already held on from the dodge before still means what it meant.
   */
  begin(x: number, y: number, bent: number): void {
    if (x === 0 && y === 0) {
      this.held = this.onward = false;
      return;
    }
    if (!this.held) this.turned = 0;
    this.held = this.onward = true;
    this.stick = Math.atan2(x, y);
    // Back to the way they asked for, but in no sharper a bend than this.
    this.turned += Math.sign(bent) * Math.max(0, Math.abs(bent) - BEND);
  }

  /** The game turned the view (rad, to the left positive). */
  view(by: number): void {
    this.turned += by;
  }

  /** How far to turn the stick at (x, y) (rad, clockwise) so that it still goes the held way. */
  turn(x: number, y: number): number {
    if (!this.onward) return 0;
    const off = x === 0 && y === 0 ? Infinity : Math.abs(wrapAngle(Math.atan2(x, y) - this.stick));
    if (off > MOVED) this.held = false;
    if (off > Math.PI / 2) this.onward = false;
    return this.held ? this.turned : 0;
  }
}
