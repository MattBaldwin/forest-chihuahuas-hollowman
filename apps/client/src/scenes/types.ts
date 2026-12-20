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
  /** Leave the game for the main menu, showing `notice` (e.g. after losing the connection). */
  leaveGame(notice: string | null): void;
  /** Request a scene change (e.g. the lobby moving everyone into the game). Not awaited. */
  goTo(scene: SceneId, params?: Record<string, unknown>): void;
}

export interface FrameContext {
  readonly dt: number;
  readonly now: number;
}

/** A client scene: owns its Three.js scene graph and resources between load() and unload(). */
export interface ClientScene {
  readonly id: SceneId;
  readonly pointer: PointerOwner;
  /**
   * Allocate resources (scene graph, asset bundles, connections). Called before enter(), with
   * the same params. A rejection aborts the transition (see `SceneManager.goTo`).
   */
  load(params?: Readonly<Record<string, unknown>>): Promise<void>;
  enter?(params: Readonly<Record<string, unknown>>): void;
  frame(frame: FrameContext): void;
  /** Leaving for scene `next` (e.g. so a connection can be kept for the scenes that adopt it). */
  exit?(next: SceneId): void;
  /** Release everything load() acquired. */
  unload(): void;
}

/** Makes a scene; may load its code on demand (#161: only the menu is in the first bundle). */
export type SceneFactory = (services: SceneServices) => ClientScene | Promise<ClientScene>;
