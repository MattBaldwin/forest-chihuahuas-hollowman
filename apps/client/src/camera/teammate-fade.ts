/**
 * Teammates in the way of the view fade (#310): one standing close to the camera, or between it
 * and the player, filled a corner of a phone's screen for a whole fight. Like the scenery in front
 * of the player, but whole: a body with a window cut in it reads as a wound. Enemies in front of the
 * player do too: an enemy who hides the player hides the fight.
 */
interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** How much of them is left: an outline, so nobody walks into a friend they cannot see. */
export const TEAMMATE_FLOOR = 0.16;
/**
 * Closer to the camera than the first they are as faint as they get (m), further than the second
 * solid. In a fight the camera stands back and to the side, and everything beside its subject is in
 * the way.
 */
const CLOSE = [2.4, 3.3] as const;
const CLOSE_IN_FIGHT = [4.6, 5.6] as const;
/** Only those nearer than the player: beside them is where friends stand (share of the way). */
const BESIDE_FROM = 0.7;
const BESIDE = 0.9;
/** The same for the line from the camera to the player (m), up to this share of the way. */
const LINE_NEAR = 0.45;
const LINE_FAR = 0.85;
const LINE_END = 0.85;
/** How fast they come and go (1/s). */
const RATE = 9;
/** Chest height above the feet (m). */
const CHEST = 1.1;

const smooth = (a: number, b: number, v: number): number => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/**
 * How solid a teammate standing at `feet` is drawn, for a camera at `eye` behind `player`'s feet;
 * `fight`: the player is trading blows.
 */
export function teammateOpacity(feet: Point, eye: Point, player: Point, fight = false): number {
  const x = feet.x - eye.x;
  const y = feet.y + CHEST - eye.y;
  const z = feet.z - eye.z;
  const px = player.x - eye.x;
  const pz = player.z - eye.z;
  const length = px * px + pz * pz;
  const along = length > 1e-6 ? (x * px + z * pz) / length : 1;
  const [near, far] = fight ? CLOSE_IN_FIGHT : CLOSE;
  let clear = Math.max(smooth(near, far, Math.hypot(x, y, z)), smooth(BESIDE_FROM, BESIDE, along));
  if (along > 0 && along < 1) {
    const off = Math.hypot(x - px * along, z - pz * along);
    const end = smooth(LINE_END, 1, along);
    clear = Math.min(clear, Math.max(end, smooth(LINE_NEAR, LINE_FAR, off)));
  }
  return TEAMMATE_FLOOR + (1 - TEAMMATE_FLOOR) * clear;
}

/**
 * How much of an enemy in the way is left. At half, a tall one that stayed there was a pale figure
 * over the player for two seconds, ribs, hands and all (#372).
 */
export const ENEMY_FLOOR = 0.35;
/** Nearer to the camera than the first an enemy is as faint as they get (m), beyond the second not. */
const ENEMY_CLOSE = [1, 1.5] as const;
/** Half as wide as they are drawn: a body, its legs alone, a head; and the player's own two (m). */
const BODY = 0.25;
const LEGS = 0.16;
const HEAD = 0.144;
const PLAYER_BODY = 0.22;
const PLAYER_HEAD = 0.11;
/** …at this height (m); a taller one is wider by as much. */
const PERSON = 1.8;
/** …and how far below that line the top of a low one has to be. */
const OVER = [-0.1, 0.15] as const;
/** Where the player's body has to be seen: the hips, and what is left of that lying down (m). */
const HIPS = 0.9;
const LYING = 0.25;
/** Whose head hides the player's is nearer to the camera than theirs, by this share of the way (cheek by cheek hides nothing). */
const BEFORE_HEAD = [0.95, 0.99] as const;
/** Who bends over one who lies there stands right beside them: up to this share of the way. */
const OVER_ONE_LYING = 0.95;

/**
 * The share of something `own` wide (its half, m) that one `half` as wide leaves in sight, `off`
 * beside the line to it and `along` that line (share of the way): the nearer to the camera, the more
 * it hides, and the further beside it is seen.
 */
function leftInSight(own: number, half: number, off: number, along: number): number {
  return Math.min(1, Math.max(0, 1 - (own + (half - off) / along) / (2 * own)));
}

/**
 * How solid an enemy of `height` metres standing at `feet` is drawn, for a camera at `eye` and the
 * local `player`'s feet; `down`: the player lies there. Only who stands between the two, or right
 * at the camera, fades: anyone else is in the fight. `chest`: where that is drawn. One who bends far
 * over covers the player with their back while their feet are well beside the line. `head` and
 * `face`: where their head is drawn, and the player's: seen from above, a tall one beside the player
 * has it right over that, with back and feet well clear.
 */
export function enemyOpacity(
  feet: Point,
  height: number,
  eye: Point,
  player: Point,
  down: boolean,
  chest: Point = feet,
  head?: Point,
  face?: Point,
): number {
  const wide = Math.max(1, height / PERSON);
  const legs = (chest === feet ? BODY : LEGS) * wide;
  const own = covering(feet, feet.y + height, legs, eye, player, down);
  // (No higher than its back: it is that which is over them.)
  const bent =
    chest === feet ? 1 : covering(chest, feet.y + height, BODY * wide, eye, player, down);
  let over = head && face ? headClear(head, wide, eye, face) : 1;
  if (down && face) {
    // Lying down they are as long as they were tall: the head is to be seen, not the hips alone.
    over = Math.min(over, covering(feet, feet.y + height, legs, eye, face, down, player.y));
    if (chest !== feet)
      over = Math.min(
        over,
        covering(chest, feet.y + height, BODY * wide, eye, face, down, player.y),
      );
  }
  return ENEMY_FLOOR + (1 - ENEMY_FLOOR) * Math.min(own, bent, over);
}

/** 0: a head at `head` hides the one at `face` from `eye`; 1: it does not. */
function headClear(head: Point, wide: number, eye: Point, face: Point): number {
  const x = head.x - eye.x;
  const y = head.y - eye.y;
  const z = head.z - eye.z;
  const px = face.x - eye.x;
  const py = face.y - eye.y;
  const pz = face.z - eye.z;
  const length = px * px + py * py + pz * pz;
  if (length < 1e-6) return 1;
  const along = (x * px + y * py + z * pz) / length;
  if (along <= 0) return 1;
  const off = Math.hypot(x - px * along, y - py * along, z - pz * along);
  return Math.max(
    leftInSight(PLAYER_HEAD, HEAD * wide, off, along),
    smooth(BEFORE_HEAD[0], BEFORE_HEAD[1], along),
  );
}

/** 0: a body at `at` with its top at `top` hides the player, or is right at the camera; 1: clear. */
function covering(
  at: Point,
  top: number,
  half: number,
  eye: Point,
  player: Point,
  down: boolean,
  ground = player.y,
): number {
  const x = at.x - eye.x;
  const z = at.z - eye.z;
  const px = player.x - eye.x;
  const pz = player.z - eye.z;
  const aside = Math.hypot(x, z);
  const nearest = Math.hypot(aside, eye.y - Math.min(top, Math.max(at.y, eye.y)));
  let clear = smooth(ENEMY_CLOSE[0], ENEMY_CLOSE[1], nearest);
  const length = px * px + pz * pz;
  const along = length > 1e-6 ? (x * px + z * pz) / length : 1;
  if (along > 0 && along < 1) {
    const line = eye.y + (ground + (down ? LYING : HIPS) - eye.y) * along;
    const off = Math.hypot(x - px * along, z - pz * along);
    const beside = leftInSight(PLAYER_BODY, half, off, along);
    const below = smooth(OVER[0], OVER[1], line - top);
    clear = Math.min(
      clear,
      Math.max(beside, below, smooth(down ? OVER_ONE_LYING : LINE_END, 1, along)),
    );
  }
  return clear;
}

/**
 * They go once they have been in the way for longer than this (s). A head that crosses the player's
 * in a lunge hides it for a frame or two: gone for that, they stayed faint for a second, beside the
 * player and hiding nothing, as they do not come back before their blow is over.
 */
const CROSSES = 0.11;
/** ... and then this fast (1/s): all of it within six frames. */
const GOES = 30;
/** Once in the way they stay faint until they have been clear of it this long (s). */
const HOLDS = 0.33;
/**
 * They go when less than the first share of the player is left in sight, and come back above the
 * second. Whoever merely stands close stays solid: an enemy about to hit must not vanish.
 */
const IN_THE_WAY = [0.5, 0.67] as const;

/** One enemy's fade: in the way or not, and nothing in between that comes and goes as they sway. */
export class EnemyFade {
  /** How solid they are drawn. */
  opacity = 1;
  private faint = false;
  private hidesFor = 0;
  private clearFor = 0;

  /**
   * `seen`: their `enemyOpacity` now. `strikes`: they are in the middle of a blow, and whoever began
   * one faint ends it so: solid again as it landed, they hid the player it hit.
   */
  update(seen: number, dt: number, strikes = false): number {
    const clear = (seen - ENEMY_FLOOR) / (1 - ENEMY_FLOOR);
    this.hidesFor = clear < IN_THE_WAY[0] ? this.hidesFor + dt : 0;
    if (this.hidesFor > CROSSES) this.faint = true;
    this.clearFor = clear > IN_THE_WAY[1] && !strikes ? this.clearFor + dt : 0;
    if (this.clearFor > HOLDS) this.faint = false;
    this.opacity = this.faint
      ? easeOpacity(this.opacity, ENEMY_FLOOR, dt, GOES)
      : easeOpacity(this.opacity, 1, dt);
    return this.opacity;
  }
}

/** `now` on its way to `to`, `dt` later; it ends exactly there, so a solid body is solid. */
export function easeOpacity(now: number, to: number, dt: number, rate = RATE): number {
  const next = now + (to - now) * (1 - Math.exp(-rate * dt));
  return Math.abs(next - to) < 0.01 ? to : next;
}
