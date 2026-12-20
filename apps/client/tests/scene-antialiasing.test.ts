import { Object3D } from 'three';
import { DEFAULT_APPEARANCE } from '@fch/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * #157: the scenes without the night post stack (menu, lobby, builder, ending) draw through the
 * anti-aliased path, never straight to the canvas (which has no MSAA). The game scene draws
 * through `PostPipeline` (see antialiasing.test.ts).
 */
const paths = vi.hoisted(() => ({
  created: [] as { quality: unknown; renders: number; disposed: boolean }[],
}));

vi.mock('../src/engine/antialiased-path', () => ({
  sceneRenderPath: (_renderer: unknown, quality: unknown) => {
    const path = { quality, renders: 0, disposed: false };
    paths.created.push(path);
    let changed = true;
    return {
      render: () => void path.renders++,
      renderIfChanged: () => {
        if (changed) path.renders++;
        changed = false;
      },
      dispose: () => void (path.disposed = true),
    };
  },
}));
vi.mock('../src/characters/rig-loader', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadPlayerRigs: () => Promise.resolve({}),
  releasePlayerRigs: () => {},
}));
vi.mock('../src/characters/player-view', () => ({
  PlayerView: class {
    readonly root = new Object3D();
    setAppearance() {}
    update() {}
    dispose() {}
  },
}));
vi.mock('../src/net/active-game', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  activeGame: () => ({ onDisconnect: () => () => {}, welcome: null }),
  closeGame: () => {},
  openGame: () => Promise.reject(new Error('not in this test')),
}));

const { SCENE_FACTORIES } = await import('../src/scenes');
const { QUALITY_PRESETS } = await import('../src/engine/quality');
const { DEFAULT_SETTINGS } = await import('../src/state/app-store');

describe('scenes draw through an anti-aliased path (#157)', () => {
  beforeEach(() => {
    paths.created.length = 0;
  });

  // Still scenes (lobby, ending) draw once and then only after a resize.
  it.each([
    ['MENU', {}, 3],
    ['LOBBY', { attach: true }, 1],
    ['BUILDER', {}, 3],
    ['ENDING', {}, 1],
  ] as const)('%s', async (id, params, renders) => {
    const direct = vi.fn();
    const quality = QUALITY_PRESETS.MEDIUM;
    const scene = await SCENE_FACTORIES[id]({
      renderer: {
        three: {},
        render: direct,
        onResize: (listener: (w: number, h: number) => void) => {
          listener(800, 450);
          return () => {};
        },
      } as never,
      assets: {} as never,
      quality,
      getSettings: () => ({ ...DEFAULT_SETTINGS, appearance: DEFAULT_APPEARANCE }),
      leaveGame: () => {},
      goTo: () => {},
    });
    await scene.load(params);
    for (let i = 0; i < 3; i++) scene.frame({ dt: 1 / 60, now: i / 60 });
    scene.unload();

    expect(direct).not.toHaveBeenCalled();
    expect(paths.created).toEqual([{ quality, renders, disposed: true }]);
  });
});
