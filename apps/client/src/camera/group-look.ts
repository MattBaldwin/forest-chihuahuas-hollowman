/**
 * Which way to look with several round the player (#372). Turned after the one they strike, an upright
 * phone's narrow view brought whoever stood beside the player round in front of the lens: in a reviewed
 * film a giant's back was the largest thing on the screen for two and a half seconds, though he had
 * been in full view before. So the view weighs all of them: nobody between the lens and the player,
 * whoever strikes wholly in the picture, then the one struck, then the others.
 *
 * Allocates nothing: numbers that change live in typed arrays (see `ThirdPersonCamera.thin`).
 */
import { acrossScreen, type FramingView } from './fight-framing';

/** No more than so many are looked at; and none further off than this (m). */
const MOST = 8;
export const ROUND = 3.2;
/** It looks for a way every so many radians, this many to each side. */
const EVERY = (6 * Math.PI) / 180;
const WAYS = 25;
/** What it costs to have one out of the picture: anyone, more for the one struck, and for one who strikes. */
const OUT = 0.5;
const OUT_STRUCK = 0.6;
const OUT_STRIKES = 1.2;
/** …and to have one before the player, seen from the lens, from this far on (m). */
const BEFORE = 1.6;
const NEARER = [0.15, 0.7] as const;
/** What a turn costs (1/rad), and by how much another way has to be better than this one. */
const TURN = 0.35;
const BETTER = 0.35;
/** One who struck counts as striking for a while (s): two who take turns are both to be seen. */
const REMEMBERS = 1.5;
/** One who strikes goes before the nearest when they do by this much more; and as if so much nearer (m). */
const GOES_BEFORE = 0.2;
const PULLS = 1.5;
/** Whom the player's own blow is for goes before those who strike, while it lasts. */
const AIMED = 1.25;
const FORGOTTEN = 0.1;
/** Half the breadth of a man (m), and how tall he is: a giant is as much broader as he is taller. */
const HALF = 0.25;
const MAN = 1.75;
/** Having turned one way, it does not turn back for so long (s). */
export const NO_RETURN = 1.2;
/** There (rad). */
const THERE = 0.02;

const smooth = (a: number, b: number, v: number): number => {
  const u = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a);
  return u * u * (3 - 2 * u);
};

export interface Spot {
  readonly x: number;
  readonly z: number;
}

export class GroupLook {
  /** [0]: the way it is turning to (rad); [1]: since it last turned (s); [2]: which way that was. */
  private readonly to = new Float64Array(3);
  private going = false;
  /** Of each looked at: how far off, how far right of straight ahead, half their breadth, their weight. */
  private readonly who = new Float64Array(MOST * 4);
  private count = 0;
  /** Everyone close by has a place here for as long as they are: who, and where they stand. */
  private readonly ids: (number | null)[] = new Array<number | null>(MOST).fill(null);
  private readonly spots: (Spot | null)[] = new Array<Spot | null>(MOST).fill(null);
  /** Of each place: half their breadth (m); how lately they struck (1: now); whether they are the one struck. */
  private readonly half = new Float64Array(MOST);
  private readonly lately = new Float64Array(MOST);
  private readonly struck = new Uint8Array(MOST);
  private readonly aimed = new Uint8Array(MOST);
  private readonly seen = new Uint8Array(MOST);
  /** Whom the picture made room for before the others. */
  private front: number | null = null;

  /** Before those of a frame are told (`see`). */
  begin(dt: number): void {
    const fades = Math.exp(-dt / REMEMBERS);
    for (let i = 0; i < MOST; i++) {
      this.lately[i]! *= fades;
      if (this.seen[i] === 0) {
        this.ids[i] = null;
        this.spots[i] = null;
        this.lately[i] = 0;
      }
      this.seen[i] = 0;
    }
  }

  /**
   * One of them: where they stand, how tall they are (m), whether they are the one struck, or strike;
   * `aimed`: the player's blow is on its way to them (that only makes room, it turns no view).
   */
  see(
    id: number,
    spot: Spot,
    tall: number,
    struck: boolean,
    strikes: boolean,
    aimed = false,
  ): void {
    let i = this.ids.indexOf(id);
    if (i < 0) i = this.ids.indexOf(null);
    if (i < 0) return;
    this.ids[i] = id;
    this.spots[i] = spot;
    this.half[i] = (HALF * Math.max(MAN, tall)) / MAN;
    this.struck[i] = struck ? 1 : 0;
    if (strikes) this.lately[i] = 1;
    this.aimed[i] = aimed ? 1 : 0;
    this.seen[i] = 1;
  }

  /** More than one. */
  get several(): boolean {
    let n = 0;
    for (let i = 0; i < MOST; i++) n += this.seen[i]!;
    return n > 1;
  }

  /** How much nearer than they are they count, for having struck of late (m). */
  pull(id: number): number {
    return PULLS * this.of(id);
  }

  /** Whether the picture makes room for `second` before the nearest: they strike, and it does not. */
  goesBefore(second: number, nearest: number): boolean {
    const ahead = this.of(second) - this.of(nearest);
    // (It stays with whom it is with until the other strikes: it would slide to and fro.)
    const stays = this.front === second && this.of(second) > FORGOTTEN;
    const before = ahead > (stays ? -GOES_BEFORE : GOES_BEFORE);
    this.front = before ? second : nearest;
    return before;
  }

  private of(id: number): number {
    const i = this.ids.indexOf(id);
    return i < 0 ? 0 : Math.max(this.lately[i]!, AIMED * this.aimed[i]!);
  }

  /** Not in a fight with several: whatever it was going to do is forgotten. */
  forget(): void {
    this.going = false;
    this.to[1] = NO_RETURN;
  }

  /** How far the view has to turn (rad, to the left positive) for the best sight of them all. */
  turn(view: Readonly<FramingView>, yaw: number, at: Spot, dt: number): number {
    const { to, who } = this;
    this.count = 0;
    for (let i = 0; i < MOST; i++) {
      const o = this.spots[i];
      if (!o || this.seen[i] === 0) continue;
      const dx = o.x - at.x;
      const dz = o.z - at.z;
      const far = Math.sqrt(dx * dx + dz * dz);
      if (far > ROUND) continue;
      const k = 4 * this.count++;
      who[k] = far;
      who[k + 1] = Math.atan2(
        Math.cos(yaw) * dx - Math.sin(yaw) * dz,
        -Math.sin(yaw) * dx - Math.cos(yaw) * dz,
      );
      who[k + 2] = this.half[i]!;
      who[k + 3] = OUT + OUT_STRUCK * this.struck[i]! + OUT_STRIKES * this.lately[i]!;
    }
    to[1] = to[1]! + dt;
    const now = this.going ? to[0]! - yaw : 0;
    let least = this.cost(view, now) + TURN * Math.abs(now) - BETTER;
    let best = now;
    for (let i = -WAYS; i <= WAYS; i++) {
      const by = i * EVERY;
      const cost = this.cost(view, by) + TURN * Math.abs(by);
      if (cost >= least) continue;
      least = cost;
      best = by;
    }
    // Never there and back: what has just been turned stays so for a while.
    if (best !== now && to[1] < NO_RETURN && best * to[2]! < 0) best = this.going ? now : 0;
    this.going = Math.abs(best) > THERE;
    to[0] = yaw + best;
    if (!this.going) return 0;
    to[1] = 0;
    to[2] = Math.sign(best);
    return best;
  }

  private cost(view: Readonly<FramingView>, by: number): number {
    const { who } = this;
    let cost = 0;
    for (let i = 0; i < this.count; i++) {
      const k = 4 * i;
      const far = who[k]!;
      const aside = who[k + 1]! + by;
      const ahead = far * Math.cos(aside);
      const breadth = who[k + 2]! / (Math.max(0.3, view.depth + ahead) * view.halfWidth);
      const out = Math.abs(acrossScreen(view, far, aside)) + breadth - 1 - (view.room ?? 0) / 2;
      cost += who[k + 3]! * smooth(-0.05, 0.5, out);
      cost += BEFORE * smooth(NEARER[0], NEARER[1], -ahead);
    }
    return cost;
  }
}
