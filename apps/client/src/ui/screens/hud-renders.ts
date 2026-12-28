/**
 * How many times the in-game HUD has rendered (#412: it rendered again with every snapshot from
 * the game). One increment per render, read by the end-to-end check through the debug handle.
 */
let renders = 0;

/** GameHud: one more render. */
export function countHudRender(): void {
  renders += 1;
}

/** Renders so far. */
export function hudRenders(): number {
  return renders;
}
