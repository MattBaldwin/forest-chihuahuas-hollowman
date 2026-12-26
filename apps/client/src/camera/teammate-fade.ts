/**
 * Teammates in the way of the view fade (#310): one standing close to the camera, or between it
 * and the player, filled a corner of a phone's screen for a whole fight. Like the scenery in front
 * of the player, but whole: a body with a window cut in it reads as a wound.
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

/** `now` on its way to `to`, `dt` later; it ends exactly there, so a solid body is solid. */
export function easeOpacity(now: number, to: number, dt: number): number {
  const next = now + (to - now) * (1 - Math.exp(-RATE * dt));
  return Math.abs(next - to) < 0.01 ? to : next;
}
