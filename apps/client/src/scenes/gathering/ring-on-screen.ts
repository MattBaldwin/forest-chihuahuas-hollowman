import { type Camera, Vector3 } from 'three';
import { projectBounds, type ScreenRect } from '../../camera/prompt-place';
import { RING_OUTER, ringMeetsPlayer, type TargetOval } from './target-marker';

/** A ground ring drawn on screen: its centre, and half its drawn width and height, CSS px. */
export interface RingOnScreen {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

const centre = new Vector3();

/**
 * Where a ground ring round `b` (radius `b.radius`, its outer line `RING_OUTER` outside it) falls on a
 * `width` × `height` screen drawn by `camera`; null behind the camera. With `ground`, each point of
 * the line stands on the ground under it, as `TargetMarker` draws it. The box of its outer line as
 * drawn: `x`, `y` its middle, `rx`, `ry` half its width and height. Writes `out` and returns it.
 * Presentation only.
 */
export function projectGroundRing(
  b: { x: number; y: number; z: number; radius: number; oval?: TargetOval | undefined },
  camera: Camera,
  width: number,
  height: number,
  out: RingOnScreen,
  ground?: (x: number, z: number) => number,
): RingOnScreen | null {
  centre.set(b.x, b.y, b.z).project(camera);
  if (centre.z > 1) return null; // behind the camera
  // The box of its outline as drawn (#397 blind review of 6b8eaa8b, point 4): taken as its near
  // half mirrored, a large ring close by reached ~40 px over its far side (perspective draws the
  // far half smaller), and the label's tip pointed at empty ground over a fallen log.
  return projectOval(
    b,
    b.oval ?? { dx: 1, dz: 0, along: b.radius, across: b.radius },
    camera,
    width,
    height,
    out,
    ground,
  );
}

/** Points round an oval ring sampled for its box on screen. */
const OVAL_SAMPLES = 32;

/**
 * A ring (round, or an oval round a downed body) as drawn (`TargetMarker`): the box of its outer
 * line on screen, with `x`, `y` that box's middle.
 */
function projectOval(
  b: { x: number; y: number; z: number },
  o: TargetOval,
  camera: Camera,
  width: number,
  height: number,
  out: RingOnScreen,
  ground?: (x: number, z: number) => number,
): RingOnScreen | null {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < OVAL_SAMPLES; i++) {
    const a = (i / OVAL_SAMPLES) * Math.PI * 2;
    const u = Math.cos(a) * (o.along + RING_OUTER);
    const w = Math.sin(a) * (o.across + RING_OUTER);
    const x = b.x + o.dx * u - o.dz * w;
    const z = b.z + o.dz * u + o.dx * w;
    // On the ground under it, as the ring is drawn (#397 blind review of 8bf8fb88, should 5: on a
    // slope the far side rose over the thing's own height, and the tag's tip ended on the line).
    const g = ground?.(x, z);
    centre.set(x, g !== undefined && Number.isFinite(g) ? g : b.y, z).project(camera);
    if (centre.z > 1) continue; // a point behind the camera
    const sx = ((centre.x + 1) / 2) * width;
    const sy = ((1 - centre.y) / 2) * height;
    left = Math.min(left, sx);
    right = Math.max(right, sx);
    top = Math.min(top, sy);
    bottom = Math.max(bottom, sy);
  }
  if (!Number.isFinite(left)) return null;
  out.x = (left + right) / 2;
  out.y = (top + bottom) / 2;
  out.rx = (right - left) / 2;
  out.ry = (bottom - top) / 2;
  return out;
}

/** The player's body as drawn, for the test below: shoulders about 0.28 m either side. */
export const PLAYER_DRAWN = { radius: 0.28, height: 1.75 } as const;

const ringScratch: RingOnScreen = { x: 0, y: 0, rx: 0, ry: 0 };
const playerScratch: ScreenRect = { left: 0, top: 0, right: 0, bottom: 0 };
const playerAt = { x: 0, y: 0, z: 0, ...PLAYER_DRAWN };

/**
 * Whether a ground ring round `thing` meets the player standing at `player` on screen (#397: the
 * pack's marked ring drew its copy through everything as a pale band across the player's neck).
 * While it does, the ring's copy drawn without the depth test is left out (`ringMeetsPlayer`).
 */
export function groundRingOverPlayer(
  thing: { x: number; y: number; z: number; radius: number },
  player: { x: number; y: number; z: number },
  camera: Camera,
  width: number,
  height: number,
): boolean {
  playerAt.x = player.x;
  playerAt.y = player.y;
  playerAt.z = player.z;
  return ringMeetsPlayer(
    projectGroundRing(thing, camera, width, height, ringScratch),
    projectBounds(playerAt, camera, width, height, playerScratch),
  );
}
