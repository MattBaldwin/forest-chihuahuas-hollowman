import { type Camera, Frustum, Matrix4, type Object3D, Sphere, type Vector3 } from 'three';
import { groundHeight } from './layout';

type Spot = { readonly x: number; readonly z: number };

/** By day whoever comes this near finds nobody there (m). */
const SHY = 11;
/** Room for all of the body: how high its middle is, and how far it reaches from there (m). */
const MIDDLE = 1.05;
const REACH = 1.45;
/** How tall it is, and how far off its shadow still counts as part of it (m). */
const TALL = 2.15;
const SHADOW = 14;

/**
 * The one who waits: by day far down the way, half behind a trunk, and gone when you get there; by
 * night at the bend. It comes and goes only while no part of it, nor its shadow, is in the picture.
 * Whoever keeps their eyes on it until morning still has it there; it is gone when they look away.
 */
export class Stalker {
  private readonly body: Object3D;
  private readonly night: Spot;
  private readonly day: Spot | null;
  private last = -1;
  private readonly view = new Frustum();

  constructor(body: Object3D, night: Spot, day: Spot | null) {
    this.body = body;
    this.night = night;
    this.day = day;
  }

  /** Once a frame, after the camera has moved. `light` points towards the sun or the moon. */
  update(daylight: number, camera: Camera, light: Vector3): void {
    // Unless the time of day was set, not reached.
    const set = Math.abs(daylight - this.last) > 0.3;
    this.last = daylight;
    const day = daylight > 0.5;
    const spot = (day && this.day) || this.night;
    const { position, visible } = this.body;
    const eye = camera.position;
    const here = !day || (!!this.day && Math.hypot(spot.x - eye.x, spot.z - eye.z) >= SHY);
    if (here === visible && (!here || (position.x === spot.x && position.z === spot.z))) return;
    if (!set) {
      camera.updateWorldMatrix(true, false);
      this.view.setFromProjectionMatrix(
        ahead.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        camera.coordinateSystem,
      );
      if ((visible && this.seen(position, light)) || (here && this.seen(spot, light))) return;
    }
    this.body.visible = here;
    if (here) position.set(spot.x, groundHeight(spot.x, spot.z) - 0.02, spot.z);
  }

  /** Whether any of it would be in the picture at `at`, or any of its shadow on the ground. */
  private seen(at: Spot, light: Vector3): boolean {
    const y = groundHeight(at.x, at.z);
    ball.center.set(at.x, y + MIDDLE, at.z);
    ball.radius = REACH;
    if (this.view.intersectsSphere(ball)) return true;
    const flat = Math.hypot(light.x, light.z) || 1;
    const long = Math.min(SHADOW, (TALL * flat) / Math.max(light.y, 0.05));
    ball.radius = 1;
    for (let d = 1; d < long + 1; d++) {
      const [x, z] = [at.x - (light.x / flat) * d, at.z - (light.z / flat) * d];
      ball.center.set(x, groundHeight(x, z) + 0.3, z);
      if (this.view.intersectsSphere(ball)) return true;
    }
    return false;
  }
}
const ahead = new Matrix4();
const ball = new Sphere();
