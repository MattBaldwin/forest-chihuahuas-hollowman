import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';

/**
 * The Hollowman's text-chat infiltration (#230; bible: Generated dialogue). Two content types:
 *
 * - `infiltrator-persona`: who he is in chat. The persona and rules the server's model prompt is
 *   built from, the username generator, his reveal name, and the phrases the rules listen for
 *   (players reacting to him, real distress) and the words his lines may never contain.
 * - `infiltrator-arc`: how his story unfolds, as an ordered list of stages. Each stage has a brief
 *   for the prompt, tells (drawn without replacement), fallback lines, limits, how it is entered
 *   and how his messages look. The sim (`Infiltrator`) runs any arc generically: adding a stage or
 *   a tell is a content change only.
 *
 * The client draws a closed set of chat effects (`CHAT_NAME_EFFECTS`, `CHAT_TEXT_EFFECTS` in
 * `@fch/protocol`); a stage picks among them.
 */

/** A phrase the rules match in player chat or his own lines (lower case, matched loosely). */
const Phrase = z
  .string()
  .min(2)
  .max(60)
  .refine((s) => s === s.toLowerCase(), { message: 'Phrases are lower case' });

/** A display name pattern: words from `words` slots and digits, e.g. `{adjective}{noun}{nn}`. */
const UsernamePattern = z.string().regex(/^(?:[A-Za-z_]|\{[a-z]+\})+$/, {
  message: 'Use letters, underscores and {slot} tokens ({n} is a digit)',
});

const InfiltratorPersonaType = defineContentType(
  'infiltrator-persona',
  z.object({
    /** Who he is, for the model's system prompt (stable text: it is cached). */
    persona: z.string().min(40),
    /** Rules for the model, one per line of the prompt. The server enforces them again. */
    rules: z.array(z.string().min(10)).min(1),
    /** His name once he reveals himself. */
    revealName: z.string().min(1).max(24),
    /** Ordinary-looking player names, one generated per session. */
    usernames: z.object({
      patterns: z.array(UsernamePattern).min(1),
      /** Word lists for the `{slot}` tokens (`{n}` is a digit and needs no list). */
      words: z.record(
        z.string().regex(/^[a-z]+$/),
        z.array(z.string().regex(/^[A-Za-z]+$/)).min(1),
      ),
    }),
    /** Player lines that count as reacting to him (asking who he is, calling him out). */
    reactionPhrases: z.array(Phrase).min(1),
    /** Player lines that show real distress: he goes silent for the rest of the session. */
    distressPhrases: z.array(Phrase).min(1),
    /** Words and phrases his lines may never contain (the server drops a line that does). */
    bannedPhrases: z.array(Phrase).min(1),
  }),
  { check: checkUsernameSlots },
);
export default InfiltratorPersonaType;
export type InfiltratorPersonaDef = ContentOf<typeof InfiltratorPersonaType>;

/** Every `{slot}` in a username pattern has a word list (`{n}` is a digit). */
export function checkUsernameSlots(
  defs: readonly {
    id: string;
    usernames: { patterns: string[]; words: Record<string, string[]> };
  }[],
): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const d of defs) {
    d.usernames.patterns.forEach((p, i) => {
      for (const [, slot] of p.matchAll(/\{([a-z]+)\}/g)) {
        if (slot !== 'n' && !d.usernames.words[slot!]) {
          out.push({
            id: d.id,
            path: ['usernames', 'patterns', i],
            message: `No word list for {${slot}}`,
          });
        }
      }
    });
  }
  return out;
}
