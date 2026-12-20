import type {
  ClientScene,
  FrameContext,
  PointerOwner,
  SceneFactory,
  SceneId,
  SceneServices,
} from './types';

export interface SceneChange {
  id: SceneId;
  pointer: PointerOwner;
  params: Readonly<Record<string, unknown>>;
}

/**
 * Runs exactly one client scene at a time. Transitions are serialized: a
 * `goTo` issued during another transition waits for it. Order on transition:
 * current.exit(next id) → current.unload() → next.load(params) → next.enter(params) → listeners.
 * If `load` rejects, no scene is active and `goTo` rejects; the scene must have released
 * whatever it acquired, and the caller decides where to go instead.
 */
export class SceneManager {
  private current: ClientScene | null = null;
  private queue: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<(change: SceneChange) => void>();
  private readonly services: SceneServices;
  private readonly factories: Readonly<Record<SceneId, SceneFactory>>;

  constructor(services: SceneServices, factories: Readonly<Record<SceneId, SceneFactory>>) {
    this.services = services;
    this.factories = factories;
  }

  get active(): ClientScene | null {
    return this.current;
  }

  onChange(listener: (change: SceneChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  goTo(id: SceneId, params: Readonly<Record<string, unknown>> = {}): Promise<void> {
    const run = async () => {
      const previous = this.current;
      if (previous) {
        previous.exit?.(id);
        previous.unload();
        this.current = null;
      }
      const next = await this.factories[id](this.services);
      await next.load(params);
      next.enter?.(params);
      this.current = next;
      for (const listener of this.listeners) listener({ id, pointer: next.pointer, params });
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }

  frame(frame: FrameContext): void {
    this.current?.frame(frame);
  }
}
