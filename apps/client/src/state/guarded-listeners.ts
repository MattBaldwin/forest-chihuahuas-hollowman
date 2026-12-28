import type { StoreApi } from 'zustand/vanilla';

/**
 * One throwing listener must not stop the others (#404). A zustand store calls its listeners one
 * after another, and a throw from one skips every listener after it and unwinds into whoever
 * published (the snapshot receiver, which then never finishes). Each listener here is called on
 * its own: a throw is logged and the next listener still runs. React's subscriptions go through
 * `subscribe` too, so they are covered.
 */
export function guardListeners<T>(store: StoreApi<T>, name: string): StoreApi<T> {
  const subscribe = store.subscribe;
  store.subscribe = (listener) =>
    subscribe((state, previous) => {
      try {
        listener(state, previous);
      } catch (error) {
        reportListenerError(name, error);
      }
    });
  return store;
}

/** Call each listener on its own; a throw is logged and the rest still run. */
export function callEach<A extends unknown[]>(
  name: string,
  listeners: Iterable<(...args: A) => void>,
  ...args: A
): void {
  for (const listener of listeners) {
    try {
      listener(...args);
    } catch (error) {
      reportListenerError(name, error);
    }
  }
}

function reportListenerError(name: string, error: unknown): void {
  const e = error instanceof Error ? error : new Error(String(error));
  console.error(`[store] a "${name}" listener threw: ${e.message}`, e.stack ?? '');
}
