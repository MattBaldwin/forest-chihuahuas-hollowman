import type { TagSpot } from './tag-place';

/*
 * The name tag and the name on Use, held steady (#296 round 4 review: walking past a pile, the
 * name flickered between the tag and the Use button frame by frame, as the clear spot came and
 * went). The tag still hides the moment its spot is gone (it never covers anything), but:
 *  - it comes back only once a clear spot has held for `TAG_HOLD_MS`;
 *  - the name moves onto Use the moment the tag goes (#296 round 5 review: waiting for the hold
 *    left about 0.4 s with no name anywhere), and stays there until the tag is back.
 * A new target starts fresh: its tag (or, with no room, its name on Use) shows at once.
 */
export const TAG_HOLD_MS = 300;

export interface TagHold {
  shown: boolean;
  /** Since when the current target has had a clear spot (null: none now). */
  spotSince: number | null;
  /** When the tag last went (or the target arrived without one); null while it shows. */
  lostAt: number | null;
}

export const createTagHold = (): TagHold => ({ shown: false, spotSince: null, lostAt: null });

export interface HeldTag {
  /** The spot to draw the tag at, or null for no tag. */
  spot: TagSpot | null;
  /** Whether the Use button carries the name. */
  nameOnUse: boolean;
}

export function holdTag(
  h: TagHold,
  spot: TagSpot | null,
  newTarget: boolean,
  now: number,
): HeldTag {
  if (newTarget) {
    h.shown = spot !== null;
    h.spotSince = spot ? now : null;
    h.lostAt = spot ? null : -Infinity;
  } else if (spot) {
    h.spotSince ??= now;
    if (!h.shown && now - h.spotSince >= TAG_HOLD_MS) {
      h.shown = true;
      h.lostAt = null;
    }
  } else {
    h.spotSince = null;
    if (h.shown) {
      h.shown = false;
      h.lostAt = now;
    }
  }
  return {
    spot: h.shown ? spot : null,
    nameOnUse: !h.shown && h.lostAt !== null,
  };
}

/**
 * Whether the Use button names the thing (#397 blind review: "Loose stones" and "Camp fire" beside
 * Use, in a fight, with no ring on either). Only while the ring is drawn on the thing: the name
 * says which thing the ring marks. With no ring (quiet in a fight, the thing off screen) there is
 * no name either; the button's verb still says what it does.
 */
export const nameOnUseWithRing = (held: HeldTag, ringDrawn: boolean): boolean =>
  held.nameOnUse && ringDrawn;

/**
 * The tag and the name on Use, for a thing the camera has faded (`faded`: a teammate between the
 * camera and the player, drawn see-through so the player can be seen). #397, the supervisor: its
 * marker is then a disc on its stem with no ring, "the button must still name them". No tag over
 * a see-through body; the Use button carries the name, whatever the ring.
 */
export function tagForSeen(held: HeldTag, ringDrawn: boolean, faded: boolean): HeldTag {
  if (faded) return { spot: null, nameOnUse: true };
  return { spot: held.spot, nameOnUse: nameOnUseWithRing(held, ringDrawn) };
}
