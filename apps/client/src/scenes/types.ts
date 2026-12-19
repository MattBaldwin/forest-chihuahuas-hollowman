import type { AssetManager } from '../assets/asset-manager';
import type { QualityPreset } from '../engine/quality';
import type { Renderer } from '../engine/renderer';
import type { Settings } from '../state/app-store';

export const SCENE_IDS = ['MENU', 'LOBBY', 'BUILDER', 'GAME', 'ENDING'] as const;
export type SceneId = (typeof SCENE_IDS)[number];

/**
 * Who receives the pointer while a scene is active:
 * - `UI`: the React overlay captures it (menus, lobby, builder controls).
 * - `WORLD`: the canvas gets it (gameplay, pointer lock); the overlay lets clicks
 *   through except on elements marked `.ui-interactive`.
 */
export type PointerOwner = 'UI' | 'WORLD';

export interface SceneServices {
  readonly renderer: Renderer;
  readonly assets: AssetManager;
  readonly quality: QualityPreset;
  /** Current player settings (sensitivity, invert-Y, ...). Read each time; they can change in play. */
  getSettings(): Settings;
}

export interface FrameContext {
  readonly dt: number;
  readonly now: number;
}

/** A client scene: owns its Three.js scene graph and resources between load() and unload(). */
export interface ClientScene {
  readonly id: SceneId;
  readonly pointer: PointerOwner;
  /** Allocate resources (scene graph, asset bundles). Called before enter(). */
  load(): Promise<void>;
  enter?(params: Readonly<Record<string, unknown>>): void;
  frame(frame: FrameContext): void;
  exit?(): void;
  /** Release everything load() acquired. */
  unload(): void;
}

export type SceneFactory = (services: SceneServices) => ClientScene;
