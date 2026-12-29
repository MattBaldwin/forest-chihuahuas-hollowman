/**
 * The page's start options (#412), from the first of:
 * - `window.fchSearch`, when a host page set it (a preview whose address keeps no options);
 * - the options this tab was asked to start with (`startWith`: the menu's "Speed test" reloads
 *   the same address, so it works where the address can't carry them);
 * - the address's `?…` part.
 * Every switch in the game reads its options through this.
 */
export function pageSearch(): string {
  const g = globalThis as { fchSearch?: unknown; location?: { search?: string } };
  if (typeof g.fchSearch === 'string') return g.fchSearch;
  const asked = stored();
  if (asked !== null) return asked;
  return g.location?.search ?? '';
}

const KEY = 'fch.startWith';

function stored(): string | null {
  try {
    return globalThis.sessionStorage?.getItem(KEY) ?? null;
  } catch {
    return null; // Storage blocked: the address alone.
  }
}

/** Start this tab again with these options (`?…`), at the same address; `null` forgets them. */
export function startWith(
  search: string | null,
  reload: () => void = () => location.reload(),
): void {
  try {
    if (search === null) globalThis.sessionStorage?.removeItem(KEY);
    else globalThis.sessionStorage?.setItem(KEY, search);
  } catch {
    // Storage blocked: nothing kept, the reload starts as the address says.
  }
  reload();
}
