import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

/**
 * Debug builds only (#404): make a HUD part throw, to check that its boundary keeps the rest
 * working. `__FCH__.breakHudPart(part, times)` makes the named part throw on its next `times`
 * renders (Infinity: every one). Never rendered in a deployed build (`DEBUG_HANDLES`).
 */
const breaks = createStore<Readonly<Record<string, number>>>(() => ({}));

export function breakHudPart(part: string, times = 1): void {
  breaks.setState({ [part]: times });
}

/** Throws while its part is set to break, counting each throw down. */
export function BreakProbe({ part }: { part: string }): null {
  const left = useStore(breaks, (s) => s[part] ?? 0);
  if (left > 0) {
    // Counted down outside this render, so the next try sees one fewer.
    queueMicrotask(() => {
      const now = breaks.getState()[part] ?? 0;
      if (now > 0 && Number.isFinite(now)) breaks.setState({ [part]: now - 1 });
    });
    throw new Error(`HUD part "${part}" broken on purpose (debug)`);
  }
  return null;
}
