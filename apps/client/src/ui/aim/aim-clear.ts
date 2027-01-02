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

/**
 * The gap kept from a world marker's parts, px: wider than from a card, since both are drawn past
 * their boxes (the stem's 6px shadow, the dot's ring). Frame 08: 8px apart by their boxes, they
 * touched on screen.
 */
export const AIM_MARKER_GAP = 12;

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
 * Whether the touch aim dot is drawn at all (#397, the supervisor's play sideways: the dot beside a
 * marker's yellow dot read as one double dot). Only while it shows something: an item in the hand
 * (it aims the swing, the throw or the light), something in reach to use (it turns amber), or
 * while aiming. With empty hands and nothing to use it marks nothing, and is not drawn.
 */
export function aimDotWanted(holding: boolean, usable: boolean, aiming: boolean): boolean {
  return holding || usable || aiming;
}

/**
 * Whether a foe in reach hides the aiming ring. Unarmed, only while the diamond is drawn on it.
 * With a melee weapon in hand, whenever a foe is marked at all (#397 review of the fight films:
 * the ring lay on the health number upright, where the diamond had stepped off a card and the
 * ring had not, and on the diamond sideways): a swing lands on the marked foe, not at the ring.
 */
export function foeHidesRing(foeInReach: boolean, diamondShown: boolean, armed: boolean): boolean {
  return foeInReach && (armed || diamondShown);
}

/**
 * Whether the aiming ring is drawn: not while a foe is marked by the diamond (it adds nothing
 * then), and not where it would lie on a card.
 */
export function reticleDrawn(
  ring: Box,
  cards: readonly Box[],
  foeMarked: boolean,
  markers: readonly Box[] = [],
): boolean {
  return !foeMarked && !onACard(ring, cards) && !onACard(ring, markers, AIM_MARKER_GAP);
}

/**
 * How far the diamond may drop below its point, px, and stay on its foe: the point is just over
 * the head, and a head at arm's length is about this tall on a phone.
 */
export const FOE_MARK_DROP = 36;

/**
 * How far down the diamond is drawn from its point, px, or null for not drawn (#393 review: a foe
 * at arm's length, its head just under the downed row, went unmarked). Clear of every card, it
 * stays on the point; touching one, it drops below it onto the foe's head, as far as
 * `FOE_MARK_DROP`; further than that it would mark nothing, and is not drawn.
 */
export function foeMarkDrop(diamond: Box, cards: readonly Box[]): number | null {
  let drop = 0;
  // Below each card it touches, until it touches none (a card it drops onto counts too).
  for (let i = 0; i <= cards.length; i++) {
    const at = { ...diamond, top: diamond.top + drop, bottom: diamond.bottom + drop };
    const hit = cards.find((c) => onACard(at, [c]));
    if (!hit) return drop;
    drop = hit.bottom + AIM_CARD_GAP - diamond.top;
    if (drop > FOE_MARK_DROP) return null;
  }
  return null;
}

/** Whether the diamond is drawn for its foe at all (`foeMarkDrop`). */
export function foeMarkDrawn(diamond: Box, cards: readonly Box[]): boolean {
  return foeMarkDrop(diamond, cards) !== null;
}
