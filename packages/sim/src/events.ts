import type { SimEvent, SimEventType } from '@fch/protocol';

type Handler<K extends SimEventType> = (event: Extract<SimEvent, { type: K }>) => void;

/**
 * Domain events raised by systems during a tick (e.g. `ENTITY_DAMAGED`).
 * Adapters (Colyseus room, worker, client effects) either subscribe with `on()`
 * or pull the tick's events with `drain()`. Handlers run synchronously at emit
 * time and must not mutate sim state.
 */
export class EventBus {
  private pending: SimEvent[] = [];
  private readonly handlers = new Map<SimEventType, Set<(event: SimEvent) => void>>();

  emit(event: SimEvent): void {
    this.pending.push(event);
    const set = this.handlers.get(event.type);
    if (set) for (const handler of set) handler(event);
  }

  on<K extends SimEventType>(type: K, handler: Handler<K>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    const h = handler as (event: SimEvent) => void;
    set.add(h);
    return () => set.delete(h);
  }

  /** Events emitted since the last drain, in emit order. */
  drain(): SimEvent[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  /** Events emitted since the last drain, without clearing them. */
  peek(): readonly SimEvent[] {
    return this.pending;
  }
}
