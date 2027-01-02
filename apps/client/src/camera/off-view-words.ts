/**
 * Which way the thing Use acts on lies when it is out of the picture, and the words for it
 * (#397 blind review of 2ec8df25, must 8). No three.js here: the HUD reads it.
 */
export type OffView = 'BEHIND' | 'LEFT' | 'RIGHT';

/** The words after the name beside Use, display only. */
export const OFF_VIEW_WORDS: Record<OffView, string> = {
  BEHIND: 'behind you',
  LEFT: 'to your left',
  RIGHT: 'to your right',
};
