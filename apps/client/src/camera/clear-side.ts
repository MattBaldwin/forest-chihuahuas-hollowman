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
/** It looks for a place every so many metres, and no further past the player's back than this. */
const EVERY = 0.15;
const ACROSS = 1.3;
/** What a metre out of its own place costs, one away from where it is going, and the player before their foe. */
const AWAY = 0.1;
const CHANGE = 0.1;
const FOE_HIDDEN = 0.35;
/** A new place has to be better by this. */
const BETTER = 0.1;
/** Nobody nearer to the lens than this (m). */
const LENS = [0.9, 1.5] as const;
/** How fast it goes, and comes back (1/s). */
const GOES = 4.5;
const COMES_BACK = 1.6;

const smooth = (a: number, b: number, v: number): number => {
  const u = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a);
  return u * u * (3 - 2 * u);
};

export class ClearSide {
  /** [0]: how far towards the player's other shoulder it has gone (m), [1]: how fast, [2]: how far it wants to. */
  readonly by = new Float64Array(3);
  /** Of each: how far to the buttons' side of the player, how far towards the camera; top; half its breadth. */
  private readonly who = new Float64Array(MOST * 4);
  private count = 0;
  /** [0], [1]: the player; [2], [3]: sine and cosine of the way it looks; [4]: which side is over the shoulder. */
  private readonly at = new Float64Array(5);

  /** Begin a frame: the player's middle as drawn, the way the camera looks (yaw) and its shoulder (1: right). */
  from(player: Point, yaw: number, side: 1 | -1): void {
    const { at } = this;
    at[0] = player.x;
    at[1] = player.z;
    at[2] = Math.sin(yaw);
    at[3] = Math.cos(yaw);
    at[4] = side;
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
    if (!on) by[2] = 0;
    else {
      const dx = eye.x - at[0]!;
      const dz = eye.z - at[1]!;
      const own = (at[3]! * dx - at[2]! * dz) * at[4]! + by[0]!;
      const back = at[2]! * dx + at[3]! * dz;
      if (back > 0.5) {
        const up = eye.y - ground;
        let best = by[2]!;
        let least = this.cost(own, best, back, up, ground) - BETTER;
        for (let d = 0; d <= own + ACROSS; d += EVERY) {
          const cost = this.cost(own, d, back, up, ground);
          if (cost >= least) continue;
          least = cost;
          best = d;
        }
        by[2] = best;
      }
    }
    const rate = by[2]! > by[0]! ? GOES : COMES_BACK;
    const off = by[0]! - by[2]!;
    const pull = by[1]! + rate * off;
    const fade = Math.exp(-rate * dt);
    by[0] = by[2]! + (off + pull * dt) * fade;
    by[1] = (by[1]! - rate * pull * dt) * fade;
    if (by[2] === 0 && Math.abs(by[0]) < 1e-3 && Math.abs(by[1]) < 1e-3) by[0] = by[1] = 0;
  }

  /** What it costs to stand `d` from its own place `own`, `back` behind the player and `up` over them. */
  private cost(own: number, d: number, back: number, up: number, ground: number): number {
    const { who, by } = this;
    const x = own - d;
    let cost = AWAY * d + CHANGE * Math.abs(d - by[2]!);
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
        const line = ground + SHOWS + (up - SHOWS) * along;
        const need = half + (PLAYER + AIR) * (1 - along);
        const beside = 1 - smooth(need * 0.6, need + AIR, Math.abs(side - x * along));
        cost += 2 * beside * (1 - smooth(-0.1, 0.2, line - who[k + 2]!));
      } else if (i === 0) {
        // Whom they strike, past the player.
        const past = Math.abs(x + ((side - x) * back) / (back - near));
        cost += FOE_HIDDEN * (1 - smooth(PLAYER * 0.5, PLAYER + half, past));
      }
    }
    return cost;
  }
}
