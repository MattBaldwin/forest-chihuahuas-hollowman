import type { Object3D } from 'three';
import { groundHeight } from './layout';

type Spot = { readonly x: number; readonly z: number };
type Eye = { x: number; z: number };

/** By day whoever comes this near finds nobody there (m). */
const SHY = 11;
/** Further round than this from the middle of the view (the cosine), nobody sees it go. */
const UNSEEN = 0.1;

/**
 * The one who waits: by night at the bend; by day where it is given a place, gone when you get there,
 * or nowhere. It never moves in sight: only while you look the other way.
 */
export class Stalker {
  private readonly body: Object3D;
  private readonly night: Spot;
  private readonly day: Spot | null;
  private last = -1;

  constructor(body: Object3D, night: Spot, day: Spot | null) {
    this.body = body;
    this.night = night;
    this.day = day;
  }

  /** Once a frame: from `eye`, looking along the level `ahead` (any length). */
  update(daylight: number, eye: Eye, ahead: Eye): void {
    // Unless the time of day was set, not reached.
    const set = Math.abs(daylight - this.last) > 0.3;
    this.last = daylight;
    const day = daylight > 0.5;
    const spot = (day && this.day) || this.night;
    const here = !day || (!!this.day && Math.hypot(spot.x - eye.x, spot.z - eye.z) >= SHY);
    const { position, visible } = this.body;
    if (!set && here === visible && (!here || position.x === spot.x)) return;
    if (!set && ((visible && seen(position, eye, ahead)) || (here && seen(spot, eye, ahead))))
      return;
    this.body.visible = here;
    if (here) position.set(spot.x, groundHeight(spot.x, spot.z) - 0.02, spot.z);
  }
}

function seen(at: Eye, eye: Eye, ahead: Eye): boolean {
  const [x, z] = [at.x - eye.x, at.z - eye.z];
  const along = x * ahead.x + z * ahead.z;
  return along > UNSEEN * Math.hypot(x, z) * Math.hypot(ahead.x, ahead.z);
}
