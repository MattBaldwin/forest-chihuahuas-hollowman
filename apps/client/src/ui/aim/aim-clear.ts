/**
 * The aim marks never lie on a HUD card (#393 review: the aiming ring lay on the health card and
 * touched the downed row; the orange diamond touched the row). Display only.
 */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Room kept between a mark and a card, px: "touching" counts as on it. */
export const AIM_CARD_GAP = 4;

/** Whether `mark`, grown by the gap, meets any of `cards`. */
export function onACard(mark: Box, cards: readonly Box[], gap = AIM_CARD_GAP): boolean {
  return cards.some(
    (c) =>
      mark.left - gap < c.right &&
      mark.right + gap > c.left &&
      mark.top - gap < c.bottom &&
      mark.bottom + gap > c.top,
  );
}

/**
 * Whether the aiming ring is drawn: not while a foe is marked by the diamond (it adds nothing
 * then), and not where it would lie on a card.
 */
export function reticleDrawn(ring: Box, cards: readonly Box[], foeMarked: boolean): boolean {
  return !foeMarked && !onACard(ring, cards);
}

/**
 * Whether the diamond is drawn at its foe: not where it would lie on a card. It is not moved off
 * the foe, which would mark nothing.
 */
export function foeMarkDrawn(diamond: Box, cards: readonly Box[]): boolean {
  return !onACard(diamond, cards);
}
