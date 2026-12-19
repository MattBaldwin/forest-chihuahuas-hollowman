/** Origin checks shared by HTTP CORS and the WebSocket upgrade. */
export function isOriginAllowed(
  origin: string | null | undefined,
  allowed: readonly string[],
): boolean {
  if (allowed.includes('*')) return true;
  // Non-browser clients (tests, health probes) send no Origin header.
  if (!origin) return true;
  return allowed.includes(origin.replace(/\/+$/, ''));
}

/** CORS headers for a request from `origin`: echo it back only when allowed. */
export function corsHeadersFor(
  origin: string | null | undefined,
  allowed: readonly string[],
): Record<string, string> {
  if (!origin || !isOriginAllowed(origin, allowed)) return { Vary: 'Origin' };
  return { 'Access-Control-Allow-Origin': allowed.includes('*') ? '*' : origin, Vary: 'Origin' };
}
