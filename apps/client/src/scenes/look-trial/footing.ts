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
