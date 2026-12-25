/**
 * When the camera takes its fighting view (#310): as an enemy comes near, so that it is in place
 * before the first blow. It never sets off while a blow is on its way: the picture holds still for
 * the wind-up, or the player sees the camera move and not the swing.
 */

/** An enemy this near brings the view in, and it stays until they are this far (m). */
export const FIGHT_NEAR = 6;
export const FIGHT_FAR = 7.5;
/** A swing's first blow has landed by now, as drawn (s). */
const LANDED = 0.3;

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
