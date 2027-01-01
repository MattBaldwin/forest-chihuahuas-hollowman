import { type Camera, Vector3 } from 'three';
import { projectBounds, type ScreenRect } from '../../camera/prompt-place';
import { RING_OUT, ringMeetsPlayer } from './target-marker';

/** A ground ring drawn on screen: its centre, and half its drawn width and height, CSS px. */
export interface RingOnScreen {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

const centre = new Vector3();
const side = new Vector3();
const near = new Vector3();

/**
 * Where a ground ring round `b` (radius `b.radius`, drawn `RING_OUT` outside it) falls on a
 * `width` × `height` screen drawn by `camera`; null behind the camera. Its half width is the ring's
 * line to the camera's right of the centre (#296 round 7); its half height its front edge, toward
 * the camera on the ground (#296 round 10). Writes `out` and returns it. Presentation only.
 */
export function projectGroundRing(
  b: { x: number; y: number; z: number; radius: number },
  camera: Camera,
  width: number,
  height: number,
  out: RingOnScreen,
): RingOnScreen | null {
  centre.set(b.x, b.y, b.z).project(camera);
  if (centre.z > 1) return null; // behind the camera
  out.x = ((centre.x + 1) / 2) * width;
  out.y = ((1 - centre.y) / 2) * height;
  const r = b.radius + RING_OUT;
  side.setFromMatrixColumn(camera.matrixWorld, 0);
  side.y = 0;
  side
    .normalize()
    .multiplyScalar(r)
    .add(centre.set(b.x, b.y, b.z));
  side.project(camera);
  out.rx = Math.abs(((side.x + 1) / 2) * width - out.x);
  near.setFromMatrixColumn(camera.matrixWorld, 2);
  near.y = 0;
  if (near.lengthSq() < 1e-6) near.set(0, 0, 1);
  near
    .normalize()
    .multiplyScalar(r)
    .add(centre.set(b.x, b.y, b.z));
  near.project(camera);
  out.ry = Math.abs(((1 - near.y) / 2) * height - out.y);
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
