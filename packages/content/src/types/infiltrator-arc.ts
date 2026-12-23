import { CHAT_NAME_EFFECTS, CHAT_TEXT_EFFECTS } from '@fch/protocol';
import { z } from 'zod';
import { Phrase, meetsPhraseGroups } from '../phrases';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';

/** A chat line he may say: short, plain, at most one chat message long. */
const Line = z.string().min(1).max(140);

/** The stages of the Hollowman's chat arc (#230); see `infiltrator-persona`. */

/**
 * When the arc moves into a stage. Every gate given must hold (time and lines in the stage
 * before); then, if any trigger is given, at least one must hold (a night reached, a camp tier
 * reached, players reacting to him). Then a seeded delay of up to `jitterSeconds`.
 */
const StageEntry = z
  .object({
    /** Gate: seconds spent in the stage before. */
    minSecondsInPrevious: z.number().min(0).optional(),
    /** Gate: his own lines in the stage before. */
    minLinesInPrevious: z.number().int().min(0).optional(),
    /** Trigger: this night has begun (Night N is the NIGHT phase of day N). */
    minNight: z.number().int().min(1).optional(),
    /** Trigger: the shared camp has reached this tier. */
    minCampTier: z.number().int().min(1).max(6).optional(),
    /** Trigger: players reacted to him this many times in all (asked who he is, ...). */
    minReactions: z.number().int().min(1).optional(),
    /** A seeded extra wait, 0 to this many seconds, once the rest holds. */
    jitterSeconds: z.number().min(0).max(600).optional(),
  })
  .strict();

const Stage = z
  .object({
    /** The stage's name in logs and the prompt, `SCREAMING_SNAKE_CASE` (e.g. `UNCANNY`). */
    key: z.string().regex(/^[A-Z][A-Z_]*$/),
    /** What he is like in this stage, for the prompt. */
    brief: z.string().min(10),
    /** Small wrongnesses to work in, one per line at most; drawn without replacement. */
    tells: z.array(z.string().min(5)),
    /** Lines he says when no generated line is available; drawn without replacement. */
    fallbackLines: z.array(Line),
    /** Lines he may say in this stage at most (0: silent). */
    maxLines: z.number().int().min(0).max(40),
    /** Least time between two of his lines, seconds. */
    minGapSeconds: z.number().min(0.5),
    /** Chance he answers a given player line (rolled once per line, seeded). */
    replyChance: z.number().min(0).max(1),
    /** After this long without his line (and some player chat since), he speaks unprompted. */
    unpromptedSeconds: z.number().positive().optional(),
    /** He speaks as soon as the stage begins (after the gap). */
    speaksOnEntry: z.boolean(),
    /**
     * A beat the stage's first line must land (needs `speaksOnEntry`): what to say, for the
     * prompt. The arc's climax uses it, so it is never left to chance.
     */
    entryBrief: z.string().min(10).optional(),
    /**
     * The first line must carry every group: at least one phrase from each, matched loosely as
     * whole words. A generated first line without them is not used; one of `entryLines` is.
     */
    entryMustInclude: z.array(z.array(Phrase).min(1)).min(1).optional(),
    /** Fallbacks for the first line, each carrying the whole beat; drawn without replacement. */
    entryLines: z.array(Line).min(1).optional(),
    enter: StageEntry,
    /**
     * How his messages look in this stage. With both `NONE` and `revealName` off, his messages
     * are indistinguishable from a player's.
     */
    display: z
      .object({
        name: z.enum(CHAT_NAME_EFFECTS),
        text: z.enum(CHAT_TEXT_EFFECTS),
        /** Speak as the persona's `revealName` instead of his player-like username. */
        revealName: z.boolean(),
      })
      .strict(),
  })
  .strict();
export type InfiltratorStageDef = z.infer<typeof Stage>;

const InfiltratorArcType = defineContentType(
  'infiltrator-arc',
  z.object({
    /** The persona this arc voices. */
    persona: z.string().regex(/^infiltrator-persona\./),
    /** The arc a room runs unless the server names another. Exactly one default. */
    default: z.boolean().optional(),
    /**
     * In order. The first is where every room starts: a silent stage (`maxLines` 0) with no
     * entry conditions. The last is where the story ends.
     */
    stages: z.array(Stage).min(2),
  }),
  { check: checkInfiltratorArcs },
);
export default InfiltratorArcType;
export type InfiltratorArcDef = ContentOf<typeof InfiltratorArcType>;

/**
 * Exactly one default arc; each starts silent, with distinct stage keys. A stage's entry beat
 * comes whole: spoken on entry, with a brief, and fallbacks that each land it.
 */
export function checkInfiltratorArcs(
  defs: readonly { id: string; default?: boolean | undefined; stages: InfiltratorStageDef[] }[],
): RuleViolation[] {
  const out: RuleViolation[] = [];
  const defaults = defs.filter((d) => d.default === true).length;
  if (defs.length > 0 && defaults !== 1) {
    out.push({ message: `Need exactly one default infiltrator arc, found ${defaults}` });
  }
  for (const d of defs) {
    const first = d.stages[0];
    if (first && first.maxLines !== 0) {
      out.push({ id: d.id, path: ['stages', 0, 'maxLines'], message: 'The first stage is silent' });
    }
    const seen = new Set<string>();
    d.stages.forEach((s, i) => {
      if (seen.has(s.key)) {
        out.push({ id: d.id, path: ['stages', i, 'key'], message: `Stage ${s.key} twice` });
      }
      seen.add(s.key);
      out.push(...checkEntryBeat(d.id, i, s));
    });
  }
  return out;
}

function checkEntryBeat(id: string, index: number, s: InfiltratorStageDef): RuleViolation[] {
  const beat = [s.entryBrief, s.entryMustInclude, s.entryLines];
  if (beat.every((part) => part === undefined)) return [];
  const at = (field: string) => ['stages', index, field];
  const out: RuleViolation[] = [];
  if (!s.speaksOnEntry) {
    out.push({ id, path: at('speaksOnEntry'), message: 'An entry beat needs speaksOnEntry' });
  }
  if (beat.some((part) => part === undefined)) {
    out.push({
      id,
      path: at('entryLines'),
      message: 'An entry beat needs entryBrief, entryMustInclude and entryLines together',
    });
  }
  s.entryLines?.forEach((line, j) => {
    if (!meetsPhraseGroups(line, s.entryMustInclude ?? [])) {
      out.push({
        id,
        path: [...at('entryLines'), j],
        message: `Entry line "${line}" misses part of entryMustInclude`,
      });
    }
  });
  return out;
}
