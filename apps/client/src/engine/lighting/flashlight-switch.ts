/**
 * What the local player's flashlight shows (#375): the sim's own state of their light, with a
 * press drawn at once. The sim decides whether a light is on (#32: it may refuse, an empty
 * battery switches it off, a respawn gives a fresh one), and the roster carries that state. A
 * press shows the other state straight away; the sim's state takes over again as soon as it
 * agrees, or after `graceSeconds` if it never does (a refused press). There is no second copy
 * that is only toggled, so the picture and the rules can never drift apart.
 */
export class FlashlightSwitch {
  private predicted: boolean | null = null;
  private until = 0;

  private readonly graceSeconds: number;

  constructor(graceSeconds = 1) {
    this.graceSeconds = graceSeconds;
  }

  /** The player pressed Light at `now` (seconds), with the sim's state at `simOn`. */
  press(simOn: boolean | undefined, now: number): void {
    this.predicted = !this.shown(simOn, now);
    this.until = now + this.graceSeconds;
  }

  /** Whether to draw the beam at `now`, given the sim's state (undefined: no light, off). */
  shown(simOn: boolean | undefined, now: number): boolean {
    const sim = simOn === true;
    if (this.predicted !== null && (this.predicted === sim || now >= this.until)) {
      this.predicted = null;
    }
    return this.predicted ?? sim;
  }

  /** Forget a press in flight (a new game). */
  reset(): void {
    this.predicted = null;
    this.until = 0;
  }
}
