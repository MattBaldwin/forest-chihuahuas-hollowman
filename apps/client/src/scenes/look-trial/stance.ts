import { MathUtils, type Object3D } from 'three';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Further than this off where the body faces, a standing player turns to the light (radians); */
const TURNS = 0.42;
/** and sooner while the view goes on round: by so much of its way (seconds). */
const SOONER = 0.16;
/** It stops with the light, in the right hand, a little to its right (radians). */
const RIGHT = 0.03;
/** So near it is faced. */
const FACED = 0.06;
/** How fast it comes round (radians a second), and how soon it is as fast as that. */
const SPIN = 5;
const GAINS = 22;
/** Walking off, it goes to the way it walks a little faster than the rules turn (720 degrees a second). */
const LEAVES = 14;

/**
 * The rules leave a standing player facing the way they last walked, however far round they look.
 * Nobody stands so with a light in the hand: past a point the drawn body turns to it, and
 * `Carriage` has the feet step round beneath. For the picture only. The rules' own heading stays as
 * it was, and the body is back on it soon after the player walks off.
 *
 * It turns the character's own root, which the game sets to the rules' heading before each frame
 * and reads after it to pose the arm: so all that hangs on the body agrees which way that is.
 */
export class Stance {
  /** How far the body is drawn off the rules' heading; and how fast it goes round. */
  off = 0;
  private rate = 0;
  private turning = false;
  /** How far it has still to go; how fast the light goes round, and where it last was. */
  private left = 0;
  private view = 0;
  private lit: number | null = null;
  /** The rules' heading as of the last frame; and the angle written then, to know it by. */
  private own = 0;
  private wrote = Number.NaN;

  /** How far down in a crouch (0 to 1): it comes round more slowly there. */
  low = 0;

  /** How much further round it will be in `t` seconds. */
  comes(t: number): number {
    if (!this.turning) return 0;
    const way = Math.sign(this.left);
    const goes = Math.max(0, way * this.rate) * t + 0.5 * GAINS * t * t;
    return way * Math.min(Math.abs(this.left), goes, SPIN * t) + this.view * t * 0.5;
  }

  /** `travels`: the heading it walks along, or null standing. `light`: where the light points, if lit. */
  turn(model: Object3D, dt: number, travels: number | null, light: number | null): void {
    const root = model.parent!;
    // (Drawn twice without the game between, it finds its own angle there, not the rules'.)
    const own = root.rotation.y === this.wrote ? this.own : root.rotation.y;
    const turned = wrap(own - this.own);
    this.own = own;
    if (!dt) this.off = this.rate = 0;
    else if (travels === null) this.face(light, own + model.rotation.y, turned, dt);
    else if (this.off) {
      // While the rules are still turning, straight to where they turn to, not after them.
      this.turning = false;
      this.rate = this.view = 0;
      this.lit = null;
      const drawn = own - turned + this.off;
      const to = Math.abs(turned) > 1e-3 ? travels - model.rotation.y : own;
      const step = LEAVES * dt;
      this.off = wrap(drawn + MathUtils.clamp(wrap(to - drawn), -step, step) - own);
      if (Math.abs(this.off) < step && Math.abs(turned) <= 1e-3) this.off = 0;
    }
    if (!this.off) {
      this.wrote = Number.NaN;
      return;
    }
    this.wrote = root.rotation.y = own + this.off;
    root.updateMatrixWorld(true);
  }

  private face(light: number | null, facing: number, turned: number, dt: number): void {
    // It is the body that stands still, whatever the rules' heading does.
    this.off = wrap(this.off - turned);
    let left = light === null ? 0 : wrap(light + RIGHT - facing - this.off);
    // Straight behind, it goes on the way it goes; from rest by the right, where the light is held.
    if (Math.abs(left) > 2.2 && (this.turning || Math.abs(left) > 2.6))
      left = Math.abs(left) * (this.turning && this.rate > 0 ? 1 : -1);
    this.left = left;
    const swept = light === null || this.lit === null ? 0 : wrap(light - this.lit) / dt;
    this.lit = light;
    this.view += (MathUtils.clamp(swept, -SPIN, SPIN) - this.view) * (1 - Math.exp(-12 * dt));
    if (light !== null && Math.abs(left + SOONER * this.view) > TURNS + RIGHT) this.turning = true;
    if (Math.abs(left) < FACED && Math.abs(this.rate) < 1 && Math.abs(this.view) < 0.3)
      this.turning = false;
    const spin = SPIN * (1 - 0.35 * this.low);
    const want = this.turning ? MathUtils.clamp(left * 6 + this.view, -spin, spin) : 0;
    this.rate += MathUtils.clamp(want - this.rate, -GAINS * dt, GAINS * dt);
    this.off = wrap(this.off + this.rate * dt);
  }
}
