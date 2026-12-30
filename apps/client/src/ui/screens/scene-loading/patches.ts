/**
 * Cut-outs of the loading pictures (#388 round 3), made from the graded pictures by
 * `docs/screenshots/scene-loading-353/round-3/tools/patches.py`. Each is under Vite's inline
 * limit, so it comes inside the script: nothing more is fetched.
 *
 * - `empty`: the lit window with its figure taken out; `figure`: the figure alone, over it.
 *   Together they are the window as it is; the figure steps aside once (`LoadingWindow`).
 * - `unlit`: the window gone out, as the game comes.
 * - `sky`: where the sky is (alpha), so the clouds drift there alone.
 */
import landscapeEmpty from './landscape-window-empty.webp';
import landscapeFigure from './landscape-window-figure.webp';
import landscapeSky from './landscape-sky.webp';
import landscapeUnlit from './landscape-window-unlit.webp';
import portraitEmpty from './portrait-window-empty.webp';
import portraitFigure from './portrait-window-figure.webp';
import portraitSky from './portrait-sky.webp';
import portraitUnlit from './portrait-window-unlit.webp';
import type { Orientation } from './picture';

export interface LoadingPatches {
  empty: string;
  figure: string;
  unlit: string;
  sky: string;
}

export const LOADING_PATCHES: Record<Orientation, LoadingPatches> = {
  portrait: {
    empty: portraitEmpty,
    figure: portraitFigure,
    unlit: portraitUnlit,
    sky: portraitSky,
  },
  landscape: {
    empty: landscapeEmpty,
    figure: landscapeFigure,
    unlit: landscapeUnlit,
    sky: landscapeSky,
  },
};
