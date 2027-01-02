import type { DownedState, RespawnReason } from '@fch/protocol';

/** The words of the downed screen (#42), kept apart from the layout so tests can read them. */
export interface DownedText {
  title: string;
  /** What happens if nobody comes: the stakes, said plainly (owner decision on #42). */
  stakes: string;
  /** What they can do now, or null. */
  hint: string | null;
  /**
   * The one thing that matters most, short enough for the card's second row when it must shrink
   * to a strip off the body (#397 follow-up, the supervisor: "gear stays here" must stay).
   */
  short: string;
}

/**
 * What the downed screen says (#296 round 10: what the clock means, and whether help can still
 * come). Revived, you keep everything; if nobody reaches you before the clock runs out, you wake
 * at camp and your gear stays where you fell, in a pack you can go back for (#42).
 */
export function downedText(down: DownedState, everyoneDown: boolean): DownedText {
  if (everyoneDown) {
    return {
      title: 'Everyone is down',
      stakes:
        'Nobody is left to get you up. Morning comes at camp, and your gear stays here in your pack.',
      hint: null,
      short: 'Your gear stays here in your pack.',
    };
  }
  if (down.alone) {
    return {
      title: 'You’re down',
      stakes:
        'Nobody can reach you. At 0:00 you wake at camp, and your gear stays here in your pack.',
      hint: null,
      short: 'Your gear stays here in your pack.',
    };
  }
  // #296 round 12, H: what to do first, in the bright line; what it means, in the dim one.
  // With a teammate up the stick stays (#397, the supervisor's decision on rule 4): crawl to them.
  return {
    title: 'You’re down',
    stakes: 'Crawl toward your teammate.',
    hint: 'Revived, you keep your gear. At 0:00 you wake at camp; your pack stays here.',
    short: 'Crawl toward your teammate.',
  };
}

/** The card after waking at camp (#42). */
export function respawnText(reason: RespawnReason, leftPack: boolean): DownedText {
  return {
    title: reason === 'TEAM_WIPE' ? 'Dawn. You woke at camp' : 'You woke at camp',
    stakes: leftPack
      ? 'Your gear is in your pack where you fell. Follow the marker to get it back.'
      : 'You had nothing on you to leave behind.',
    hint: null,
    short: leftPack ? 'Your gear is where you fell.' : 'You left nothing behind.',
  };
}
