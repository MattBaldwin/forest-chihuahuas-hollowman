/**
 * Structural sharing for snapshot data: keep the previous object wherever the new value is equal,
 * so anything that compares by identity (React selectors through `useGameState`, memoized views)
 * sees "unchanged" for every part of the state that did not change, even though each snapshot
 * arrives as freshly decoded objects.
 */

/** Deep equality for plain JSON-like data (objects, arrays, primitives). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    if (!Object.hasOwn(b, k)) return false;
    if (!sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) {
      return false;
    }
  }
  return true;
}

/**
 * `next`, reusing `prev`'s values wherever they are equal: `prev` itself when everything is equal,
 * otherwise a copy of `next` whose unchanged fields are `prev`'s objects (one level deep per call,
 * recursing into changed objects).
 */
export function share<T>(prev: T | undefined, next: T): T {
  if (prev === undefined || Object.is(prev, next)) return next;
  if (
    typeof prev !== 'object' ||
    typeof next !== 'object' ||
    prev === null ||
    next === null ||
    Array.isArray(prev) !== Array.isArray(next)
  ) {
    return next;
  }
  if (Array.isArray(next)) {
    const p = prev as unknown[];
    if (p.length !== next.length) return next;
    let same = true;
    const out = next.map((v, i) => {
      const s = share(p[i], v);
      if (s !== p[i]) same = false;
      return s;
    });
    return (same ? prev : out) as T;
  }
  const p = prev as Record<string, unknown>;
  const n = next as Record<string, unknown>;
  const keys = Object.keys(n);
  let same = keys.length === Object.keys(p).length;
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const s = Object.hasOwn(p, k) ? share(p[k], n[k]) : n[k];
    if (!Object.hasOwn(p, k) || s !== p[k]) same = false;
    out[k] = s;
  }
  return (same ? prev : out) as T;
}
