/**
 * When the camera takes its fighting view (#310): as an enemy comes near, so that it is in place
 * before the first blow. It never sets off while a blow is on its way: the picture holds still for
 * the wind-up, or the player sees the camera move and not the swing.
 */

/** An enemy this near brings the view in, and it stays until they are this far (m). */
export const FIGHT_NEAR = 6;
export const FIGHT_FAR = 7.5;
/** Running on with one this near behind them (m), they are chased, and have not left the fight. */
export const CHASED = 3.2;
/** A swing's first blow has landed by now, as drawn (s). */
const LANDED = 0.3;

/** Another has to be this much nearer before the view follows them instead (m). */
const NEARER = 0.4;

/**
 * Whom the player trades blows with, for the view to follow: the one they already do, unless
 * another in `range` is clearly nearer. `off`: how far each is (m).
 */
export class Trading<Id> {
  private best = Infinity;
  private id: Id | null = null;

  /** Ask again: `now` is whom they fight already. */
  begin(): void {
    this.best = Infinity;
    this.id = null;
  }

  see(id: Id, off: number, range: number, now: Id | null): void {
    if (off >= range) return;
    const far = id === now ? off - NEARER : off;
    if (far >= this.best) return;
    this.best = far;
    this.id = id;
  }

  get with(): Id | null {
    return this.id;
  }
}

export class FightView {
  /** The view to take (`CameraInput`). */
  fighting = false;
  dodged = false;
  /** [0]: how long the player has been swinging (s). In a typed array: see `ThirdPersonCamera.thin`. */
  private readonly swing = new Float64Array(1);

  /** `near`: how far the nearest enemy is (m); `trading`: blows are being traded. */
  update(near: number, trading: boolean, swinging: boolean, dodging: boolean, dt: number): void {
    this.swing[0] = swinging ? this.swing[0]! + dt : 0;
    const winding = swinging && this.swing[0]! < LANDED;
    if (!trading && near > (this.fighting ? FIGHT_FAR : FIGHT_NEAR)) this.fighting = false;
    else if (!winding) this.fighting = true;
    if (dodging) this.dodged = true;
    else if (swinging && !winding) this.dodged = false;
  }
}
