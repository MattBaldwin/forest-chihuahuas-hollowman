/**
 * The camera steps aside before somebody hides the player (#372). In a fight it stands two metres
 * over the player's shoulder, so that the one they strike shows past them: whoever comes to stand on
 * that side is then right before it. Here it looks for the place nearest to its own, along the line
 * across the view, from which the player is seen, and goes there gently. The way it looks never turns.
 *
 * It is told where they are drawn, not where they stand: one who strikes bends a metre forward.
 * Allocates nothing: numbers that change live in typed arrays (see `ThirdPersonCamera.thin`).
 */
interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** No more than so many are looked at. */
const MOST = 8;
/** Half the player's breadth (m), how high up the middle of what must show of them is, and the air beside it. */
const PLAYER = 0.22;
const SHOWS = 1.15;
const AIR = 0.14;
/** …and of one who lies on the ground, whichever way: half as far as is to be seen, and how high. */
const LYING = 0.5;
const LIES = 0.25;
/** It looks for a place every so many metres, and no further past the player's back than this. */
const EVERY = 0.15;
const ACROSS = 1.3;
/** What a metre out of its own place costs, one away from where it is going, and the player before their foe. */
const AWAY = 0.2;
const AWAY_OUT = 0.08;
const CHANGE = 0.1;
const FOE_HIDDEN = 0.6;
/** ... and somebody else within reach. */
const OTHER_HIDDEN = 0.5;
/** For whom they strike it also goes further out over the shoulder, by as many places as this at most. */
const OUT = 8;
/** ... and upright, where a metre is a third of the picture. */
const OUT_UPRIGHT = 5;
/** A new place has to be better by this. */
const BETTER = 0.1;
/** So many places at most; and how long somebody who was in the way of one counts there (s). */
const PLACES = 48;
const REMEMBERS = 2.5;
/** Nobody nearer to the lens than this (m). */
const LENS = [0.9, 1.5] as const;
/** How fast it goes, and comes back (1/s). */
const GOES = 5;
/** Upright the view is narrow, and a metre aside is a third of the picture: gently. */
const GOES_UPRIGHT = 2.2;
const COMES_BACK = 1.6;

const smooth = (a: number, b: number, v: number): number => {
  const u = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a);
  return u * u * (3 - 2 * u);
};

export class ClearSide {
  /** [0]: how far towards the player's other shoulder it has gone (m; below 0: further out), [1]: how fast, [2]: how far it wants to. */
  readonly by = new Float64Array(3);
  /** Of each: how far to the buttons' side of the player, how far towards the camera; top; half its breadth. */
  private readonly who = new Float64Array(MOST * 4);
  private count = 0;
  /** The phone is held upright. */
  upright = false;
  private wide = PLAYER;
  private high = SHOWS;
  /** How much was hidden from each place lately, dying away: two who strike in turns are both there. */
  private readonly taken = new Float64Array(PLACES);
  /** [0], [1]: the player; [2], [3]: sine and cosine of the way it looks; [4]: which side is over the shoulder. */
  private readonly at = new Float64Array(5);

  /** Begin a frame: the player's middle as drawn, the way they look (yaw), its shoulder (1: right), and whether they lie on the ground. */
  from(player: Point, yaw: number, side: 1 | -1, lies = false): void {
    const { at } = this;
    at[0] = player.x;
    at[1] = player.z;
    at[2] = Math.sin(yaw);
    at[3] = Math.cos(yaw);
    at[4] = side;
    this.wide = lies ? LYING : PLAYER;
    this.high = lies ? LIES : SHOWS;
    this.count = 0;
  }

  /** Someone who may stand in the way: where their trunk is drawn, how high their head is, half their breadth. */
  add(body: Point, top: number, half: number): void {
    if (this.count >= MOST) return;
    const { at, who } = this;
    const dx = body.x - at[0]!;
    const dz = body.z - at[1]!;
    const k = 4 * this.count++;
    who[k] = (at[3]! * dx - at[2]! * dz) * at[4]!;
    who[k + 1] = at[2]! * dx + at[3]! * dz;
    who[k + 2] = top;
    who[k + 3] = half;
  }

  /** Move on by `dt`, with the camera at `eye` now and the player's feet at `ground`; `on`: in a fight. */
  settle(eye: Point, ground: number, on: boolean, dt: number): void {
    const { at, by } = this;
    if (!on) {
      by[2] = 0;
      this.taken.fill(0);
    } else {
      const dx = eye.x - at[0]!;
      const dz = eye.z - at[1]!;
      // (Place `OUT` is its own.)
      const own = (at[3]! * dx - at[2]! * dz) * at[4]! + by[0]! + OUT * EVERY;
      const back = at[2]! * dx + at[3]! * dz;
      if (back > 0.5) {
        const up = eye.y - ground;
        const { taken } = this;
        const last = Math.min(PLACES - 1, Math.floor((own + ACROSS) / EVERY));
        const forgets = Math.exp(-dt / REMEMBERS);
        const now = Math.min(last, OUT + Math.round(by[2]! / EVERY));
        let best = now;
        let least = Infinity;
        for (let i = 0; i <= last; i++)
          taken[i] = Math.max(taken[i]! * forgets, this.hides(own - i * EVERY, back, up, ground));
        const first = this.upright ? OUT - OUT_UPRIGHT : 0;
        for (let i = -1; i <= last; i++) {
          if (i >= 0 && i < first) continue;
          // (Where it is, first: another place has to be better than that.)
          const at = i < 0 ? now : i;
          const cost =
            taken[at]! +
            EVERY * ((at > OUT ? AWAY : -AWAY_OUT) * (at - OUT) + CHANGE * Math.abs(at - now));
          if (cost >= least) continue;
          least = i < 0 ? cost - BETTER : cost;
          best = at;
        }
        by[2] = (best - OUT) * EVERY;
      }
    }
    const goes = this.upright ? GOES_UPRIGHT : GOES;
    const rate = Math.abs(by[2]!) > Math.abs(by[0]!) || by[2]! * by[0]! < 0 ? goes : COMES_BACK;
    const off = by[0]! - by[2]!;
    const pull = by[1]! + rate * off;
    const fade = Math.exp(-rate * dt);
    by[0] = by[2]! + (off + pull * dt) * fade;
    by[1] = (by[1]! - rate * pull * dt) * fade;
    if (by[2] === 0 && Math.abs(by[0]) < 1e-3 && Math.abs(by[1]) < 1e-3) by[0] = by[1] = 0;
  }

  /** How much is hidden from `x` across the view, `back` behind the player and `up` over them. */
  private hides(x: number, back: number, up: number, ground: number): number {
    const { who } = this;
    let cost = 0;
    for (let i = 0; i < this.count; i++) {
      const k = 4 * i;
      const side = who[k]!;
      const near = who[k + 1]!;
      const half = who[k + 3]!;
      if (near > 0) {
        const along = near / back;
        // Right before the lens, whatever is behind them.
        const lens = Math.sqrt((side - x) * (side - x) + (near - back) * (near - back));
        cost += 1 - smooth(LENS[0] + half, LENS[1] + half, lens);
        if (along >= 1) continue;
        const line = ground + this.high + (up - this.high) * along;
        const need = half + (this.wide + AIR) * (1 - along);
        const beside = 1 - smooth(need * 0.6, need + AIR, Math.abs(side - x * along));
        cost += 2 * beside * (1 - smooth(-0.1, 0.2, line - who[k + 2]!));
      } else {
        // Whom they strike, past the player; and whoever they may strike next.
        const past = Math.abs(x + ((side - x) * back) / (back - near));
        const far = Math.sqrt(side * side + near * near);
        const counts = i === 0 ? FOE_HIDDEN : OTHER_HIDDEN * (1 - smooth(1.6, 2.4, far));
        cost += counts * (1 - smooth(PLAYER * 0.5, PLAYER + half, past));
      }
    }
    return cost;
  }
}
