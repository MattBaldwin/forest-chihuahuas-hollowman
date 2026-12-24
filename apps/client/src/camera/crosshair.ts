/**
 * Where the crosshair is on screen (#273). Upright, the follow camera shifts its lens so the
 * optical centre, where the view, the flashlight and the aim point, sits a third of the way down
 * the screen rather than in the middle. The game scene publishes that height here each frame it
 * changes; pings aim at it by default, and the HUD draws the reticle and the prompts around it
 * through the `--crosshair-y` CSS custom property (a percentage from the top of the screen).
 */
let ndcY = 0;

/** The crosshair's height in normalized device coordinates (0 = the middle, 1 = the top). */
export function crosshairNdcY(): number {
  return ndcY;
}

/** `--crosshair-y` for an NDC height: the distance from the top of the screen, in percent. */
export function crosshairCssY(y: number): string {
  return `${(((1 - y) / 2) * 100).toFixed(3)}%`;
}

/** The game scene: publish the crosshair's height (0 when it leaves, back to the middle). */
export function setCrosshairNdcY(y: number): void {
  if (y === ndcY) return;
  ndcY = y;
  if (typeof document === 'undefined') return;
  if (y === 0) document.documentElement.style.removeProperty('--crosshair-y');
  else document.documentElement.style.setProperty('--crosshair-y', crosshairCssY(y));
}

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/**
 * How far along the crosshair's line its point may be, metres: where an upright view looks up
 * past the ground, the point stays this far out along the line (#273).
 */
export const CROSSHAIR_REACH = 30;

/** On a landscape screen the point is this far along the view, as before #273. */
export const LEVEL_AIM_DISTANCE = 20;

/**
 * The point the crosshair is on (#273), which the local flashlight and the aim sent to the
 * authority are both pointed at, so the three meet there. Upright (`portrait` 1), it is where the
 * crosshair's line from the camera (`eye` along the unit `dir`) meets level ground at `groundY`,
 * no further than `CROSSHAIR_REACH` out; on a landscape screen (0), `LEVEL_AIM_DISTANCE` along the
 * view, unchanged; in between, a blend as the phone turns. Writes `out` and returns it.
 */
export function crosshairPoint<T extends Vec3Like>(
  eye: Vec3Like,
  dir: Vec3Like,
  groundY: number,
  portrait: number,
  out: T,
): T {
  let t = CROSSHAIR_REACH;
  if (dir.y < -1e-6) t = Math.min(t, Math.max(0, (eye.y - groundY) / -dir.y));
  t = LEVEL_AIM_DISTANCE + (t - LEVEL_AIM_DISTANCE) * portrait;
  out.x = eye.x + dir.x * t;
  out.y = eye.y + dir.y * t;
  out.z = eye.z + dir.z * t;
  return out;
}

/** The pitch (radians, up positive) of the line from (`x`, `y`, `z`) to `to`. */
export function pitchTo(x: number, y: number, z: number, to: Vec3Like): number {
  const dx = to.x - x;
  const dz = to.z - z;
  return Math.atan2(to.y - y, Math.sqrt(dx * dx + dz * dz));
}
