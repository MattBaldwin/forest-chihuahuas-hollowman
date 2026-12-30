import { Vector3 } from 'three';

/** How many moments the boughs near the camera go by (`ltHeld`), and how far apart they are (s). */
export const GLANCES = 5;
export const APART = 1 / 30;
/** Past these it is another view, not a movement: metres between two pictures, and seconds. */
const LEAP = 1.5;
const PAUSE = 0.5;

interface Moment {
  at: number;
  readonly eye: Vector3;
  readonly who: Vector3;
}

/**
 * Where the camera and the player were a moment ago. A bough's share is worked out in the shader
 * from where the camera is, and a quick turn took it from all to nothing between two pictures. It is
 * the mean over the last few moments instead: the same share once the camera stands still, and in
 * between it goes over as many pictures, without a number to keep for every bough.
 */
export class Glances {
  private readonly past: Moment[] = [];
  private spare: Moment[] = [];
  private followed = false;

  /** Notes the moment `at` (s) and writes the last ones into `eyes` and `whos`, newest first. */
  update(
    at: number,
    eye: Vector3,
    who: Vector3,
    follows: boolean,
    eyes: Vector3[],
    whos: Vector3[],
  ): void {
    const last = this.past[0];
    if (
      last &&
      (at < last.at ||
        at > last.at + PAUSE ||
        follows !== this.followed ||
        last.eye.distanceTo(eye) > LEAP)
    )
      this.spare.push(...this.past.splice(0));
    this.followed = follows;
    if (this.past[0]?.at === at) {
      this.past[0].eye.copy(eye);
      this.past[0].who.copy(who);
    } else {
      const m = this.spare.pop() ?? { at, eye: new Vector3(), who: new Vector3() };
      m.at = at;
      m.eye.copy(eye);
      m.who.copy(who);
      this.past.unshift(m);
    }
    const oldest = at - (GLANCES - 1) * APART;
    while (this.past.length > 2 && this.past.at(-2)!.at <= oldest)
      this.spare.push(this.past.pop()!);
    let i = 0;
    for (let k = 0; k < GLANCES; k++) {
      const t = at - k * APART;
      while (i < this.past.length - 1 && this.past[i + 1]!.at >= t) i++;
      const [a, b] = [this.past[i]!, this.past[i + 1] ?? this.past[i]!];
      const f = a.at > b.at ? Math.min(1, Math.max(0, (a.at - t) / (a.at - b.at))) : 0;
      eyes[k]!.lerpVectors(a.eye, b.eye, f);
      whos[k]!.lerpVectors(a.who, b.who, f);
    }
  }
}
