import type { Difficulty, SessionLength } from '@fch/protocol';

/** Player-facing names for lobby settings (bible: Short ~75 min, Standard ~2 h, Long ~3 h). */
export const SESSION_LENGTH_LABELS: Readonly<Record<SessionLength, string>> = {
  SHORT: 'Short (~75 min)',
  STANDARD: 'Standard (~2 h)',
  LONG: 'Long (~3 h)',
};

export const DIFFICULTY_LABELS: Readonly<Record<Difficulty, string>> = {
  EASY: 'Easy',
  NORMAL: 'Normal',
  HARD: 'Hard',
};

/** The share link for a game code, on this site. */
export function joinLink(code: string, origin = globalThis.location?.origin ?? ''): string {
  return `${origin}/join/${code}`;
}
