import { describe, expect, it } from 'vitest';
import { SceneManager } from '../src/scenes/scene-manager';
import type { ClientScene, SceneId, SceneServices } from '../src/scenes/types';

function recorder() {
  const log: string[] = [];
  const exits: SceneId[] = [];
  const make =
    (id: SceneId, pointer: 'UI' | 'WORLD' = 'UI', delay = 0) =>
    (): ClientScene => ({
      id,
      pointer,
      async load() {
        log.push(`${id}:load`);
        if (delay) await new Promise((r) => setTimeout(r, delay));
      },
      enter(params) {
        log.push(`${id}:enter:${JSON.stringify(params)}`);
      },
      frame() {
        log.push(`${id}:frame`);
      },
      exit(next) {
        log.push(`${id}:exit`);
        exits.push(next);
      },
      unload() {
        log.push(`${id}:unload`);
      },
    });
  const factories = {
    MENU: make('MENU'),
    LOBBY: make('LOBBY', 'UI', 5),
    BUILDER: make('BUILDER'),
    GAME: make('GAME', 'WORLD'),
    ENDING: make('ENDING'),
  };
  return { log, exits, manager: new SceneManager({} as SceneServices, factories) };
}

describe('SceneManager', () => {
  it('unloads the old scene before loading the next, then notifies', async () => {
    const { log, exits, manager } = recorder();
    const changes: string[] = [];
    manager.onChange((c) => changes.push(`${c.id}/${c.pointer}`));
    await manager.goTo('MENU');
    manager.frame({ dt: 0.016, now: 0 });
    await manager.goTo('GAME', { mode: 'SINGLE_PLAYER' });
    expect(log).toEqual([
      'MENU:load',
      'MENU:enter:{}',
      'MENU:frame',
      'MENU:exit',
      'MENU:unload',
      'GAME:load',
      'GAME:enter:{"mode":"SINGLE_PLAYER"}',
    ]);
    expect(changes).toEqual(['MENU/UI', 'GAME/WORLD']);
    expect(exits).toEqual(['GAME']); // a scene learns where it is going
    expect(manager.active?.id).toBe('GAME');
  });

  it('serializes overlapping transitions', async () => {
    const { log, manager } = recorder();
    const a = manager.goTo('LOBBY');
    const b = manager.goTo('BUILDER');
    manager.frame({ dt: 0, now: 0 }); // nothing active yet: no-op
    await Promise.all([a, b]);
    expect(log).toEqual([
      'LOBBY:load',
      'LOBBY:enter:{}',
      'LOBBY:exit',
      'LOBBY:unload',
      'BUILDER:load',
      'BUILDER:enter:{}',
    ]);
  });

  it('keeps working after a scene fails to load', async () => {
    const { manager } = recorder();
    const broken = new SceneManager(
      {} as SceneServices,
      {
        ...Object.fromEntries(
          (['MENU', 'LOBBY', 'BUILDER', 'GAME', 'ENDING'] as const).map((id) => [
            id,
            () =>
              ({ id, pointer: 'UI', load: async () => {}, frame() {}, unload() {} }) as ClientScene,
          ]),
        ),
        GAME: () => ({
          id: 'GAME',
          pointer: 'WORLD',
          load: () => Promise.reject(new Error('boom')),
          frame() {},
          unload() {},
        }),
      } as never,
    );
    await expect(broken.goTo('GAME')).rejects.toThrow('boom');
    await broken.goTo('MENU');
    expect(broken.active?.id).toBe('MENU');
    expect(manager.active).toBeNull();
  });
});
