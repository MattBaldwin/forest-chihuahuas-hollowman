import type { Object3D, PerspectiveCamera, Scene } from 'three';
import type { WorldData } from '@fch/worldgen';
import type { StreamingStats } from './bench-results';

/** What the game scene hands a director once its world is built. */
export interface DirectorContext {
  readonly scene: Scene;
  readonly world: WorldData;
  heightAt(x: number, z: number): number;
  /** Give `root`'s materials the zone fog, as the scene does for its own objects. */
  applyLook(root: Object3D): void;
  /** The player characters' roots (positions are current after each frame's update). */
  players(): Iterable<Object3D>;
  /** What zone streaming has done so far (#31), for the results. */
  streaming?(): StreamingStats;
  /** Parts of the frame a director may switch off and on again (the speed test, #412). */
  parts?: SceneParts;
}

/** A part of the game's frame the speed test switches off in turn (#412). */
export type ScenePart =
  | 'shadows'
  | 'groundCover'
  | 'trees'
  | 'people'
  | 'post'
  | 'simulation'
  | 'messages'
  | 'halfResolution'
  /** The clock test (#412): the render scale at 0.6 while off. */
  | 'lowScale'
  /** The clock test: every other tree and plant of the forest's scatter not drawn while off. */
  | 'plantsHalf'
  /** The clock test: the render scale at 0.15 while off, so what is left costs little by pixel. */
  | 'tinyScale'
  /** The clock test: three of four ground-cover plants not drawn while off. */
  | 'coverQuarter'
  /** The clock test: every other tree not drawn while off. */
  | 'treesHalf'
  /** The clock test: ground cover lit plainly while off, with no shadow lookups (a rough look). */
  | 'coverPlain'
  /** The clock test: the forest's leaves cut at their alpha test while off, not blended by coverage. */
  | 'alphaCut'
  /**
   * The clock test (speed test 4): the GPU given no draws while off. The renderer does all of its
   * main-thread work as ever (lists, state, uniforms, buffers); only the draw calls are dropped.
   */
  | 'draws'
  /**
   * The clock test: one plain material over the whole scene while off. The same draws and
   * vertices, with next to no vertex or pixel shading (no wind, no light, no alpha test).
   */
  | 'shading'
  /** The clock test: while off, the perf overlay asks the GPU its question each time, as before. */
  | 'gpuQuery'
  /** The clock test: the plants' wind (their vertex animation) left out of their shaders while off. */
  | 'plantsStill'
  /** The clock test: half of each plant's triangles drawn while off, in the same number of draws. */
  | 'plantTrisHalf'
  /**
   * The clock test: ground cover without shadow lookups while off, as `&cover=unshaded` draws it
   * (its own material, the shadow code compiled out); the crowns keep theirs.
   */
  | 'coverShaded'
  /**
   * The clock test: ground cover with its nine-tap shadow filter only within `NEAR_SHADE_M`, one
   * hardware sample beyond, while off (the forest lane measured under 0.1 % of pixels changed).
   */
  | 'coverFarShade'
  /**
   * The clock test: with `&grass=opaque` (#419), the solid plants drawn as before while off: the
   * leaf cards' material, cut at its alpha test, instead of the solid one that cuts nothing.
   */
  | 'grassOpaque'
  /**
   * The clock test: what is close drawn first while off (`&order=near`'s order, #419, switched at
   * run time); on, the order the page loaded with.
   */
  | 'drawOrder';

export interface SceneParts {
  set(part: ScenePart, on: boolean): void;
}

/**
 * Takes over the game scene's camera and adds load to it (the benchmark, #156). The game scene
 * calls the registered director, if any, at load, every frame after its own camera update, and
 * at unload. No director is registered in normal play, so the game is unchanged.
 */
export interface SceneDirector {
  load(ctx: DirectorContext): void;
  /**
   * Called after the game camera has updated; may move it. Returns where the zone air should
   * follow (the camera, when flying away from the player), or null to keep the player.
   */
  frame(dt: number, camera: PerspectiveCamera): { x: number; z: number } | null;
  unload(): void;
}

let current: SceneDirector | null = null;

export const sceneDirector = {
  set(director: SceneDirector | null): void {
    current = director;
  },
  get(): SceneDirector | null {
    return current;
  },
};
