/**
 * Work that stops now and then: each `yield` is a place where the browser may draw, so that the
 * loading screen keeps moving through seconds of it.
 */
export type Parts<T = void> = Generator<undefined, T, undefined>;

/** All of it in one go. */
export function atOnce<T>(parts: Parts<T>): T {
  for (;;) {
    const { done, value } = parts.next();
    if (done) return value;
  }
}

/** With a `pause` wherever `most` milliseconds have gone by since the last one. */
export async function inParts<T>(
  parts: Parts<T>,
  pause: () => Promise<void>,
  most = 30,
): Promise<T> {
  let since = performance.now();
  for (;;) {
    const { done, value } = parts.next();
    if (done) return value;
    if (performance.now() - since < most) continue;
    await pause();
    since = performance.now();
  }
}
