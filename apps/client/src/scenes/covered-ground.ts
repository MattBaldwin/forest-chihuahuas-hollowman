/** Below this wanted speed (m/s) there is no stride to hold back. */
const WALKS = 0.3;
/** How long the stride takes to follow what is really covered (s): shorter than a step. */
const FOLLOWS = 0.09;
/** Covering this much of the wanted ground counts as all of it: starts, corners and corrections. */
const NEARLY_ALL = 0.8;
/** For longer than a frame or two that came late (s), so little of it is standing: what a body pressed against something trembles. */
const NEARLY_NONE = 0.12;
const STUCK = 0.04;
/** From this on its legs go along with what it really covers (m/s). */
const SLIDES = 0.45;

/**
 * How fast a drawn figure really gets on. The velocity in the simulation is the one it wants: held
 * by a woodpile it still says a full run, and the legs ran on the spot. This looks at the ground the
 * drawn figure covers from frame to frame, and holds the speed its legs are given back to that.
 * It never adds speed, and leaves it untouched while nothing is in the way.
 */
export class CoveredGround {
  private x = NaN;
  private z = 0;
  /** The share of the wanted ground that is covered, eased. */
  private share = 1;
  /** For how long it has covered next to none (s). */
  private stuck = 0;

  /** The speed to stride at: `wanted` (m/s), or less if the figure at `x`, `z` does not get on. */
  speed(wanted: number, x: number, z: number, dt: number): number {
    // Not a number the first time. (Not `Math.hypot`: that makes new objects of its numbers, here
    // for everybody drawn, every frame.)
    const far = Math.sqrt((x - this.x) ** 2 + (z - this.z) ** 2);
    this.x = x;
    this.z = z;
    if (!(wanted > WALKS)) {
      this.share = 1;
      this.stuck = 0;
      return wanted;
    }
    if (dt > 0 && far >= 0) {
      const now = Math.min(1, far / dt / wanted);
      // Up against something it stops at once: another step on the spot looks like a mistake.
      this.stuck = now < NEARLY_NONE ? this.stuck + dt : 0;
      if (this.stuck > STUCK) this.share = now;
      this.share += (now - this.share) * (1 - Math.exp(-dt / FOLLOWS));
    }
    const got = (this.share - NEARLY_NONE) / (NEARLY_ALL - NEARLY_NONE);
    // Shoved aside along something it does cover ground, however little of what it wants that is: at a
    // run it slid past a box on two straight legs (#326).
    const slides = this.share * wanted;
    const least = slides > SLIDES ? this.share : 0;
    return wanted * Math.min(1, Math.max(least, got));
  }
}
