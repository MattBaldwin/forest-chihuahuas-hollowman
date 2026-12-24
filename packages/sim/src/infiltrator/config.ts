/**
 * Limits of the Hollowman's chat rules (#230) that are not per stage. Agent's choice. The model
 * call budget per room is the server's (`HOLLOWMAN_MAX_CALLS_PER_ROOM`); each stage's own cap
 * (`maxLines`) bounds his lines whatever the server does.
 */
export interface InfiltratorConfig {
  /** Player lines kept for context (the prompt's "last ~30 chat lines"). */
  recentLines: number;
  /** His own lines kept (in the prompt, so he does not repeat himself). */
  ownLines: number;
  /** Player lines waiting for an answer; older ones fall away. */
  maxCandidates: number;
  /** How much more likely he answers a line that reacts to him than any other. */
  reactionWeight: number;
}

export const DEFAULT_INFILTRATOR: Readonly<InfiltratorConfig> = {
  recentLines: 30,
  ownLines: 12,
  maxCandidates: 6,
  reactionWeight: 4,
};
