/**
 * Room for the ones the player fights (#310). The view belongs to the player: with the stick held on
 * it does not turn after an attacker behind them. So the picture itself makes room: it slides, to the
 * side and up, until the nearest attacker stands clear of the thumbs, and where they are too near the
 * lens for that, the camera goes back a little further. The player leaves the middle for it, never
 * the picture.
 *
 * In screen units (NDC: the picture is 2 wide and 2 high). Allocates nothing: numbers that change
 * live in typed arrays (see `ThirdPersonCamera.thin`).
 */
export interface Standing {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Where the touch controls are, as the picture is held: how far out they begin, how high they go. */
export interface Thumbs {
  buttons: number;
  buttonsTop: number;
  /** The column of buttons at the screen's edge: where it begins, and how high the highest reaches. */
  column: number;
  columnTop: number;
  /** The lower ones further in: where they begin, and how high they reach. */
  low: number;
  lowTop: number;
  stick: number;
  stickTop: number;
}

/** Between a body and the buttons it stands beside (NDC). */
const AIR = 0.01;

/** Half a body's breadth, arms and all; what must show of it, from the knees to the hair (m). */
const BREADTH = 0.32;
const KNEES = 0.45;
const SHOES = 0.1;
const HAIR = 1.8;
/** So far inside the picture's edges they stay. */
const EDGE = 0.95;
/** The player: how far to a side of the middle, and how high their hair may go. */
const PLAYER_ASIDE = 0.48;
/** …with a second one to be seen: room for the one is taken from the other. */
const PLAYER_AMONG = 0.3;
/** …and in a leap, for as long as that lasts. */
const PLAYER_LEAPS = 0.6;
const PLAYER_TOP = 0.86;
/** …and their whole body to the stick's side, where a button stands by the stick. */
const STICK_SIDE = 0.64;
/** The picture never slides further than this. */
/** The middle of their body goes no higher than this, whoever else that would show. */
const PLAYER_MIDDLE = 0.38;
/** The ground this far ahead of them (m) stays below this: some horizon is always in the picture. */
const GROUND_AHEAD = 12;
const GROUND_TOP = 0.82;
const MOST_ASIDE = 1;
const MOST_UP = 0.7;
/** Nearer to the lens than the first (m, along the view) no slide shows them; from the second it counts whole. */
const TOO_NEAR = [1.0, 1.8] as const;
/** This far from the lens they are seen from the knees up (m along the view, over the ground). */
const SEEN_FROM = 2.9;
/** The second one counts whole this near to the player, and not at all from there (m). */
const SECOND = [2.2, 3.4] as const;
/** Room is made whole for one of whom this much stays beyond the edge all the same, and none from there. */
const HOPELESS = [0.6, 1.2] as const;
/** Room above a head for what the hands do there (m), and how near the picture's top it may come. */
const OVER_HEAD = 0.1;
const HEAD_TOP = 0.93;
/** The picture goes down no further than this for a head, nor the player's shoes below that. */
const MOST_DOWN = 0.5;
const SHOES_LOW = -0.86;
/** How fast that comes, and goes again: they stoop and rise with every blow (1/s). */
const HEADS_COME = 5.5;
const HEADS_BACK = 1.5;
/** How soft the controls' upper edge is, so that nothing jumps as someone crosses it. */
const SOFT = 0.25;

const between = (a: number, b: number, v: number): number => {
  const u = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a);
  return u * u * (3 - 2 * u);
};

export class FightRoom {
  /** What to slide by: [0] towards the buttons' side, [1] up. [2]: how far the camera wants to be (m).
   * [3]: how far up at most, for the player's own head. [4]: how far down, for a taller one's. */
  readonly want = new Float64Array(5);
  /** How tall the nearest and the second one are (m). */
  readonly tall = new Float64Array(2).fill(HAIR);
  /**
   * How far the picture has come down for a tall one's head, and how fast; [2]: seconds since the
   * last frame. Eased here, not in the camera: V8 fits only so much into its update, and one more
   * small call there put the numbers of another on the heap (`frame-allocations.test.ts`).
   */
  readonly down = new Float64Array(3);
  /** Whether it has, or is about to. */
  private lowers = false;
  /** [0]: how far up the picture is by now, whatever is asked of it. */
  readonly up = new Float64Array(1);
  /** [0]: how far to a side of the player the nearest stands, off the view's line, or before them (0..1). */
  readonly beside = new Float64Array(1);
  /** [0] to [4]: someone's place on the screen: across, half their breadth, knees, hair; how much they
   * count. [5]: their shoes. */
  private readonly at = new Float64Array(6);

  /**
   * Where it is seen from. [0] to [2]: the camera, [3] and [4]: the sine and cosine of the way it
   * looks (yaw), [5] and [6]: of how far down (pitch); [7] and [8]: the tangent of half the angle it
   * sees, up and across; [9] and [10]: where it draws what it looks at, across and up, before any
   * slide. In an array, not as arguments: a double handed to a function lands on the heap.
   */
  readonly from = new Float64Array(11);
  /** [0]: how far the nearest is out of the picture, whatever room is made (0..1). */
  readonly gone = new Float64Array(1);
  /** [0]: how far they have been given up, as they have been gone for a while (0..1). */
  readonly given = new Float64Array(1);
  /** [0]: how much of a leap this is (0..1). */
  readonly leap = new Float64Array(1);
  /** [0]: how much of a dodge past someone, and the blow after it, this is (0..1). */
  readonly dodge = new Float64Array(1);
  /** [0]: how much of a sprint the player is in (0..1). */
  readonly sprint = new Float64Array(1);

  /** `side`: the buttons' (1: right). Nobody to make room for: null. */
  look(
    side: 1 | -1,
    player: Standing,
    foe: Standing | null,
    other: Standing | null,
    thumbs: Readonly<Thumbs>,
  ): void {
    const { want, at, from, down } = this;
    // Towards what the last frame asked for: a critically damped spring's exact answer.
    if (this.lowers) {
      const goal = want[4]!;
      const rate = goal > down[0]! ? HEADS_COME : HEADS_BACK;
      const off = down[0]! - goal;
      const pull = down[1]! + rate * off;
      const fade = Math.exp(-rate * down[2]!);
      down[0] = goal + (off + pull * down[2]!) * fade;
      down[1] = (down[1]! - rate * pull * down[2]!) * fade;
      if (goal === 0 && Math.abs(down[0]) < 1e-3) {
        down[0] = down[1] = 0;
        this.lowers = false;
      }
    }
    want.fill(0);
    want[3] = MOST_UP;
    this.beside[0] = 1;
    this.gone[0] = 0;
    if (!foe) return;
    const sin = from[3]!;
    const cos = from[4]!;
    const calm = other ? PLAYER_AMONG : PLAYER_ASIDE;
    const aside = calm + (PLAYER_LEAPS - calm) * this.leap[0]!;
    // The player's own room first: it bounds the others'.
    this.place(side, player);
    // (0.9 m up is a third of the way from knees to hair.)
    const middle = at[2]! + (at[3]! - at[2]!) / 3;
    const most = Math.max(
      0,
      Math.min(
        MOST_UP,
        PLAYER_TOP - at[3]!,
        PLAYER_MIDDLE - middle,
        GROUND_TOP - this.ground(player),
      ),
    );
    const mine = at[0]!;
    const mineWide = at[1]!;
    const mineLow = at[2]!;
    const mineShoes = at[5]!;
    // Someone at the picture's far edge pushes the player towards the buttons, and so over them.
    this.place(side, foe);
    const pushed = between(EDGE - 2 * SOFT, EDGE, at[1]! - at[0]!) * at[4]!;
    want[3] = most;
    let lift = Math.min(most, Math.max(0, thumbs.buttonsTop - mineLow)) * pushed;
    // The second one's wish, then the nearest's, which goes before it.
    for (let k = 0; k < 2; k++) {
      const who = k === 0 ? other : foe;
      if (!who) continue;
      this.place(side, who);
      const x = at[0]!;
      const breadth = at[1]!;
      const knees = at[2]!;
      const counts = at[4]! * (k === 0 ? this.share(who, player) : 1);
      if (counts <= 0) continue;
      // Up, over the controls where they stand in line with those, else into the picture.
      const over = between(thumbs.buttons - SOFT, thumbs.buttons, x + breadth);
      const left = between(thumbs.stick - SOFT, thumbs.stick, breadth - x);
      const clear = Math.max(
        -EDGE - knees,
        (thumbs.buttonsTop - at[5]!) * over,
        (thumbs.stickTop - knees) * left,
      );
      lift = Math.max(lift, Math.min(most, Math.max(0, clear)) * counts);
    }
    want[1] = lift;
    // Down again, as far as it takes for the tallest head: a blow is seen coming up there.
    let lower = 0;
    for (let k = 0; k < 2; k++) {
      const who = k === 0 ? other : foe;
      if (!who) continue;
      this.place(side, who);
      const counts = at[4]! * (k === 0 ? this.share(who, player) : 1);
      lower = Math.max(lower, (this.head(who, 1 - k) + lift - HEAD_TOP) * counts);
    }
    lower = Math.min(lower, MOST_DOWN, Math.max(0, mineShoes + lift - SHOES_LOW));
    want[4] = lower;
    if (lower > 0) this.lowers = true;
    let slide = 0;
    for (let k = 0; k < 2; k++) {
      const who = k === 0 ? other : foe;
      if (!who) continue;
      this.place(side, who);
      const x = at[0]!;
      const breadth = at[1]!;
      const waist = (at[2]! + at[3]!) / 2 + lift - lower;
      const counts = at[4]! * (k === 0 ? this.share(who, player) : 1);
      if (counts <= 0) continue;
      // Whatever is still beside the controls keeps clear of them, the buttons before the stick.
      const shoes = at[5]! + lift - lower;
      const byButtons = 1 - between(thumbs.buttonsTop - SOFT / 2, thumbs.buttonsTop, shoes);
      const byStick = 1 - between(thumbs.stickTop, thumbs.stickTop + SOFT, waist);
      const high = EDGE - (EDGE - thumbs.buttons) * byButtons - breadth;
      const low = Math.min(high, -EDGE + (EDGE - thumbs.stick) * byStick + breadth);
      const goal = Math.min(high, Math.max(low, x + slide)) - x;
      slide += (goal - slide) * counts;
    }
    // The picture comes up slowly. In a sprint it would be two seconds before the player was over the
    // buttons, and they ran on under them: there the player stays clear beside them.
    const over =
      between(thumbs.buttonsTop - SOFT, thumbs.buttonsTop, mineLow + lift - lower) *
      (1 - this.sprint[0]!);
    const inner = Math.max(mine, thumbs.buttons - mineWide - AIR);
    const room = inner + (Math.max(inner, aside) - inner) * over;
    // Whatever the others ask, the player comes clear of the column, unless they stand above it, or
    // for the moment of a leap or a dodge: there the one they strike at has to stay in the picture.
    // (By where the picture is, not by where it is asked to go: it may not get there.)
    const now = Math.min(lift, this.up[0]!) - lower;
    const low = between(thumbs.lowTop - SOFT / 4, thumbs.lowTop, mineShoes + now);
    const column = thumbs.low + (thumbs.column - thumbs.low) * low - mineWide - AIR;
    const above = Math.max(
      between(thumbs.columnTop, thumbs.columnTop + SOFT, mineLow + now),
      this.leap[0]!,
      this.dodge[0]!,
    );
    const beside = Math.min(room, column + Math.max(0, room - column) * above);
    // …and of the button beside the stick, on the other side.
    const crouch = Math.min(aside, STICK_SIDE - mineWide);
    const least = -crouch - (aside - crouch) * Math.max(this.leap[0]!, this.dodge[0]!);
    slide = Math.min(beside - mine, Math.max(least - mine, slide));
    // Room that still would not show them is none: the player runs on in the middle, not under the
    // buttons, with someone out of the picture on their heels.
    this.place(side, foe);
    const beyond = Math.abs(at[0]! + slide) + at[1]! - 1;
    this.gone[0] = between(HOPELESS[0], HOPELESS[1], beyond / (2 * at[1]!));
    const shows = 1 - this.gone[0]! * this.given[0]!;
    slide *= shows;
    want[1] = lift * shows;
    want[4] = lower * shows;
    want[0] = Math.min(MOST_ASIDE, Math.max(-MOST_ASIDE, slide));
    // How much further back it takes for the nearest to be seen from the knees up, and to stand at
    // one side of the picture with the player at the other.
    const dx = foe.x - from[0]!;
    const dz = foe.z - from[2]!;
    const across = (cos * (foe.x - player.x) - sin * (foe.z - player.z)) * side;
    const apart = Math.abs(across);
    const behind = sin * (foe.x - player.x) + cos * (foe.z - player.z);
    this.beside[0] = 1 - (1 - between(0.3, 1, apart)) * between(0, 0.8, behind);
    // (One on the stick's side: from the picture's edge to the buttons there is room for both, whole.)
    const open = (apart + BREADTH) / (from[8]! * (EDGE + PLAYER_ASIDE));
    const both = (apart + 2 * BREADTH) / (from[8]! * (EDGE + thumbs.column));
    const wide = across < 0 ? open + Math.max(0, both - open) * (1 - this.sprint[0]!) : open;
    want[2] = Math.max(SEEN_FROM, wide) + sin * dx + cos * dz;
    if (!other) return;
    // …and for the second one to fit in beside them: where two strike in turns, one at each side, a
    // picture that shows only one of them would slide to and fro (#372).
    const second = (cos * (other.x - player.x) - sin * (other.z - player.z)) * side;
    const span = Math.max(0, across, second) - Math.min(0, across, second) + 2 * BREADTH;
    const here = sin * (player.x - from[0]!) + cos * (player.z - from[2]!);
    const all = (span / (2 * EDGE * from[8]!) + here) * this.share(other, player);
    want[2] = Math.max(want[2]!, all);
  }

  /** How much the second one counts (0..1). */
  private share(who: Standing, player: Standing): number {
    const dx = who.x - player.x;
    const dz = who.z - player.z;
    return 1 - between(SECOND[0], SECOND[1], Math.sqrt(dx * dx + dz * dz));
  }

  /** How high on the screen the ground ahead of the player is, before any slide. */
  private ground(player: Standing): number {
    const { from } = this;
    const dx = player.x - from[0]!;
    const dz = player.z - from[2]!;
    const ahead = GROUND_AHEAD - (from[3]! * dx + from[4]! * dz);
    const h = player.y - from[1]!;
    const depth = Math.max(0.3, ahead * from[6]! + h * from[5]!);
    return (h * from[6]! - ahead * from[5]!) / (depth * from[7]!) + from[10]!;
  }

  /** How high on the screen the top of the nearest's (0) or the second one's (1) head is. */
  private head(who: Standing, i: number): number {
    const { from } = this;
    const ahead = -(from[3]! * (who.x - from[0]!) + from[4]! * (who.z - from[2]!));
    const h = who.y - from[1]! + this.tall[i]! + OVER_HEAD;
    const depth = Math.max(0.3, ahead * from[6]! + h * from[5]!);
    return (h * from[6]! - ahead * from[5]!) / (depth * from[7]!) + from[10]!;
  }

  /** Someone's place on the screen, the buttons' side positive (`at`). */
  private place(side: 1 | -1, who: Standing): void {
    const { at, from } = this;
    const dx = who.x - from[0]!;
    const dz = who.z - from[2]!;
    const foot = who.y - from[1]!;
    const right = from[4]! * dx - from[3]! * dz;
    const ahead = -(from[3]! * dx + from[4]! * dz);
    const sp = from[5]!;
    const cp = from[6]!;
    const middle = Math.max(0.3, ahead * cp + (foot + 1.1) * sp) * from[8]!;
    at[0] = (right / middle + from[9]!) * side;
    at[1] = BREADTH / middle;
    for (let i = 0; i < 3; i++) {
      const h = foot + (i === 0 ? KNEES : i === 1 ? HAIR : SHOES);
      const depth = Math.max(0.3, ahead * cp + h * sp);
      at[i < 2 ? 2 + i : 5] = (h * cp - ahead * sp) / (depth * from[7]!) + from[10]!;
    }
    at[4] = between(TOO_NEAR[0], TOO_NEAR[1], ahead);
  }
}
