import { InstancedBufferAttribute, type Mesh, type Object3D } from 'three';
import { groundHeight } from './layout';

type Spot = { readonly x: number; readonly z: number };
type Eye = { x: number; z: number };

/** By day whoever comes this near finds nobody there (m). */
const SHY = 11;
/** Further round than this from the middle of the view (the cosine), nobody sees it go. */
const UNSEEN = 0.1;
/** Added to how much is left: it goes in grains (`TURN` in the material). */
const ASH = 3;
/** Daylight at which the night's figure begins to go with the dark, and by which it is gone. */
const PALES = { from: 0.18, gone: 0.42 } as const;

/**
 * The one who waits: by day far down the way, half behind a trunk, and gone when you get there; by
 * night at the bend. It never moves in sight: only while you look the other way. Whoever keeps
 * their eyes on it until morning sees it come apart with the last of the dark.
 */
export class Stalker {
  private readonly body: Object3D;
  private readonly night: Spot;
  private readonly day: Spot;
  private last = -1;
  /** How much of it there is (`aSwap`): 0 is all of it. One number, for the whole body. */
  private readonly left = new InstancedBufferAttribute(new Float32Array(1), 1);
  private readonly skin: Mesh[] = [];
  private readonly rest: Object3D[] = [];

  constructor(body: Object3D, night: Spot, day: Spot) {
    this.body = body;
    this.night = night;
    this.day = day;
    body.traverse((o) => {
      if (!(o as Mesh).isMesh) return;
      // Its eyes are lights, not skin: they go out as the face, the last of it, begins to go.
      if (!(o as Mesh).castShadow) return void this.rest.push(o);
      (o as Mesh).geometry.setAttribute('aSwap', this.left);
      this.skin.push(o as Mesh);
    });
  }

  private fade(left: number): void {
    const swap = left >= 1 ? 0 : ASH + left;
    if (this.left.array[0] === swap) return;
    this.left.array[0] = swap;
    this.left.needsUpdate = true;
    for (const o of this.skin) o.castShadow = left > 0.5;
    for (const o of this.rest) o.visible = left > 0.36;
  }

  /** Once a frame: from `eye`, looking along the level `ahead` (any length). */
  update(daylight: number, eye: Eye, ahead: Eye): void {
    // Unless the time of day was set, not reached.
    const set = Math.abs(daylight - this.last) > 0.3;
    this.last = daylight;
    const spot = daylight > 0.5 ? this.day : this.night;
    const { position } = this.body;
    const t = Math.min(1, Math.max(0, (daylight - PALES.from) / (PALES.gone - PALES.from)));
    const left = 1 - t * t * (3 - 2 * t);
    const out = position.x === this.night.x && position.z === this.night.z;
    this.fade(out ? left : 1);
    if (out && !left) this.body.visible = false;
    const here = spot === this.night ? left > 0 : Math.hypot(spot.x - eye.x, spot.z - eye.z) >= SHY;
    const { visible } = this.body;
    if (!set && here === visible && (!here || position.x === spot.x)) return;
    if (!set && ((visible && seen(position, eye, ahead)) || (here && seen(spot, eye, ahead))))
      return;
    this.body.visible = here;
    if (here) position.set(spot.x, groundHeight(spot.x, spot.z) - 0.02, spot.z);
    this.fade(here && spot === this.night ? left : 1);
  }
}

function seen(at: Eye, eye: Eye, ahead: Eye): boolean {
  const [x, z] = [at.x - eye.x, at.z - eye.z];
  const along = x * ahead.x + z * ahead.z;
  return along > UNSEEN * Math.hypot(x, z) * Math.hypot(ahead.x, ahead.z);
}
