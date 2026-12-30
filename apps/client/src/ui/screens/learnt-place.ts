/**
 * Where the "New recipes / In Crafting" note goes (#296 round 11 review: upright it covered the
 * pack button, sideways it sat on the player's head and touched the crosshair). It names the
 * pack, so it goes beside the pack button first: to its left, level with it, then under the pack
 * and menu row. Failing those, the first clear spot down the screen, nearest the pack across. It
 * never overlaps anything it is given to keep clear: buttons, cards, the downed rows, the name
 * tag, the crosshair and the player. Display only.
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LearntView {
  width: number;
  height: number;
  safe: { top: number; right: number; bottom: number; left: number };
}

/**
 * What the note keeps off: every drawn control, card and mark (the player is added apart). The
 * tag is its outline path, not the svg it is drawn in: that svg covers the whole screen (fixed,
 * inset 0), so taking it left no spot clear and the note never showed while a tag was up (#397).
 * The blurred shadow under the outline is left out, as tag-card.spec measures the tag.
 */
export const LEARNT_KEEP_CLEAR = [
  '[data-touch-button]',
  '[data-testid="touch-stick"]',
  '[data-keep-clear]',
  '[data-testid="downed-stack"]',
  '[data-testid="interact-prompt"]',
  '[data-testid="interact-tag-shape"] path:not(.carved-shadow)',
  '[data-testid="reticle"]',
  '[data-testid="status-markers"] [data-layout]',
  '[data-testid="xp-bar"]',
  '[data-testid="vitals"]',
].join(', ');

/** Room kept between the note and anything else, px. */
export const LEARNT_GAP = 8;
/** The search grid's step, px. */
const STEP = 4;

export const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const grow = (b: Box, by: number): Box => ({
  left: b.left - by,
  top: b.top - by,
  right: b.right + by,
  bottom: b.bottom + by,
});

/**
 * The note's top-left corner, or null with nowhere clear. `held`, the spot it has now, is kept
 * while it stays clear, so the note does not move under the reader's eye.
 */
export function placeLearnt(
  size: { width: number; height: number },
  view: LearntView,
  pack: Box | null,
  keepClear: readonly Box[],
  held: { left: number; top: number } | null = null,
): { left: number; top: number } | null {
  const { width: w, height: h } = size;
  const minX = view.safe.left + LEARNT_GAP;
  const maxX = view.width - view.safe.right - LEARNT_GAP - w;
  const minY = view.safe.top + LEARNT_GAP;
  const maxY = view.height - view.safe.bottom - LEARNT_GAP - h;
  if (maxX < minX || maxY < minY) return null;
  const blocked = keepClear.map((b) => grow(b, LEARNT_GAP));
  const clear = (left: number, top: number): boolean => {
    if (left < minX - 0.5 || left > maxX + 0.5 || top < minY - 0.5 || top > maxY + 0.5)
      return false;
    const box = { left, top, right: left + w, bottom: top + h };
    return !blocked.some((b) => overlaps(box, b));
  };
  if (held && clear(held.left, held.top)) return held;
  const clampX = (x: number) => Math.min(maxX, Math.max(minX, x));
  const clampY = (y: number) => Math.min(maxY, Math.max(minY, y));
  if (pack) {
    const level = clampY((pack.top + pack.bottom) / 2 - h / 2);
    const besideLeft = pack.left - LEARNT_GAP - w;
    // Left of the pack, level with it; then sliding left along that line.
    for (let x = besideLeft; x >= minX; x -= STEP)
      if (clear(x, level)) return { left: x, top: level };
    // Under the pack and menu row, its right edge under the pack's right edge, then further down.
    for (let y = clampY(pack.bottom + LEARNT_GAP); y <= maxY; y += STEP) {
      for (let x = clampX(pack.right - w); x >= minX; x -= STEP)
        if (clear(x, y)) return { left: x, top: y };
    }
  }
  // Anywhere, top down, nearest the pack (or the middle) across.
  const towardX = pack ? clampX(pack.right - w) : clampX(view.width / 2 - w / 2);
  for (let y = minY; y <= maxY; y += STEP) {
    for (let d = 0; d <= maxX - minX; d += STEP) {
      for (const x of d === 0 ? [towardX] : [towardX - d, towardX + d]) {
        if (x < minX || x > maxX) continue;
        if (clear(x, y)) return { left: x, top: y };
      }
    }
  }
  return null;
}
