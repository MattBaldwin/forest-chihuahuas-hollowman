import { drawnHeight } from './ground';

type Height = (x: number, z: number) => number;
let height: Height = drawnHeight;

/** The ground as drawn under the new people (#326): the trial's own, or the world they are put in. */
export const underfoot: Height = (x, z) => height(x, z);

/** Stands them on another ground (null: the trial's again). Where it has none yet, they are level at 0. */
export function standOn(ground: Height | null): void {
  height = ground
    ? (x, z) => {
        const y = ground(x, z);
        return Number.isFinite(y) ? y : 0;
      }
    : drawnHeight;
}

/** Something round that stands about (metres), and the same with corners: half its width and depth, turned by `yaw`. */
interface Round {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}
interface Boxy {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly w: number;
  readonly d: number;
}
let rounds: readonly Round[] = [];
let boxes: readonly Boxy[] = [];

/** What stands about where they are: stones, trunks, logs, tents. Both lists may still grow. */
export function amongst(round: readonly Round[] = [], boxy: readonly Boxy[] = []): void {
  [rounds, boxes] = [round, boxy];
}

/** How far a place is inside the nearest of what stands about (metres; 0: free). */
export function inSolid(x: number, z: number, room = 0): number {
  let deep = 0;
  for (const o of rounds) deep = Math.max(deep, o.r + room - Math.hypot(o.x - x, o.z - z));
  for (const o of boxes) {
    const [sin, cos] = [Math.sin(o.yaw), Math.cos(o.yaw)];
    const [dx, dz] = [x - o.x, z - o.z];
    const u = o.w + room - Math.abs(dx * cos - dz * sin);
    const v = o.d + room - Math.abs(dx * sin + dz * cos);
    deep = Math.max(deep, Math.min(u, v));
  }
  return deep;
}
