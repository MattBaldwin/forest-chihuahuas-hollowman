import type { DownedState, RespawnReason } from '@fch/protocol';

/** The words of the downed screen (#42), kept apart from the layout so tests can read them. */
export interface DownedText {
  title: string;
  /** What happens if nobody comes: the stakes, said plainly (owner decision on #42). */
  stakes: string;
  /** What they can do now, or null. */
  hint: string | null;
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
    };
  }
  if (down.alone) {
    return {
      title: 'You’re down',
      stakes:
        'Nobody can reach you. At 0:00 you wake at camp, and your gear stays here in your pack.',
      hint: null,
    };
  }
  return {
    title: 'You’re down',
    stakes: 'Hold on: a teammate can still get you up, with all your gear.',
    hint: 'At 0:00 you wake at camp, and your pack stays here. Crawl toward them.',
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
  };
}
