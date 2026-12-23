import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { InfiltratorPersonaDef } from '@fch/content';
import { MAX_CHAT_LENGTH, sanitizePlainText } from '@fch/protocol';
import {
  meetsPhraseGroups,
  phraseMatcher,
  similarity,
  type InfiltratorTurn,
  type TurnSource,
} from '@fch/sim';
import { z } from 'zod';
import type { HollowmanEffort } from '../config';
import { systemPrompt, turnPrompt } from './prompt';

/**
 * `hollow-voice` (#230; bible: Generated dialogue): writes the words for a turn the sim's
 * `Infiltrator` asked for. The only place the game calls a model. It never decides anything the
 * rules decide (when he speaks, which stage, whom he answers); it only writes, checks and falls
 * back:
 *
 * 1. Without a client (no key), or once the room's call budget is spent: the turn's fallback line.
 * 2. Otherwise one structured-output request (`{ text }`) with a timeout. A timeout, an error, a
 *    refusal or any stop but `end_turn` falls back.
 * 3. Every line, generated or fallback, must pass `checkLine`: plain text of at most
 *    `MAX_CHAT_LENGTH` code points after sanitizing, no banned phrase, and not a near-repeat of
 *    his own lines, and when the turn carries a beat (a stage's first line), it lands it. A
 *    generated line that fails gets the fallback; a fallback that fails: silence.
 */

/** What the voice needs of the SDK client (tests and the e2e server pass a stand-in). */
export interface VoiceClient {
  messages: Pick<Anthropic['messages'], 'parse'>;
}

export interface HollowVoiceOptions {
  /** Null: fallback lines only. */
  client: VoiceClient | null;
  persona: InfiltratorPersonaDef;
  model: string;
  effort: HollowmanEffort;
  timeoutMs: number;
  /** Cost guard for the room. */
  maxCalls: number;
  /** Diagnostics: why a line fell back or was dropped (never the chat text). */
  onEvent?: (event: VoiceEvent) => void;
}

/** Why a turn got the words it did (for logs and tests). */
export type VoiceOutcome =
  | 'MODEL'
  | 'NO_CLIENT'
  | 'BUDGET_SPENT'
  | 'TIMEOUT'
  | 'ERROR'
  | 'REFUSAL'
  | 'BAD_STOP'
  | 'REJECTED';

export interface VoiceEvent {
  turnId: number;
  outcome: VoiceOutcome;
  /** For `REJECTED`: why the line was not used. */
  rejection?: LineRejection;
  /** For `BAD_STOP` and `ERROR`: the stop reason or error class. */
  detail?: string;
}

export interface VoiceResult {
  text: string;
  source: TurnSource;
}

export type LineRejection = 'EMPTY' | 'TOO_LONG' | 'BANNED' | 'REPEAT' | 'MISSING_BEAT';

/** Lines at least this similar (trigram Jaccard) to one of his own are repeats. */
export const NEAR_DUPLICATE = 0.6;

/** The model's reply. */
const Reply = z.object({ text: z.string() });

export class HollowVoice {
  private readonly options: HollowVoiceOptions;
  private readonly banned: (text: string) => string | null;
  private readonly system: string;
  private calls = 0;

  constructor(options: HollowVoiceOptions) {
    this.options = options;
    this.banned = phraseMatcher(options.persona.bannedPhrases);
    this.system = systemPrompt(options.persona);
  }

  /** Model calls this room has made (the cost guard counts them). */
  get callsMade(): number {
    return this.calls;
  }

  /** The words for a turn, or null: he stays quiet this time. Never throws. */
  async write(turn: InfiltratorTurn): Promise<VoiceResult | null> {
    const generated = await this.generate(turn);
    if (generated !== null) {
      const rejection = this.checkLine(generated, turn.ownLines, turn.beat?.mustInclude);
      if (rejection === null) {
        this.emit(turn.turnId, 'MODEL');
        return { text: sanitizeLine(generated), source: 'MODEL' };
      }
      this.emit(turn.turnId, 'REJECTED', { rejection });
    }
    if (
      turn.fallback !== null &&
      this.checkLine(turn.fallback, turn.ownLines, turn.beat?.mustInclude) === null
    ) {
      return { text: sanitizeLine(turn.fallback), source: 'FALLBACK' };
    }
    return null;
  }

  /** Null if the line may be said; else why not. */
  checkLine(
    text: string,
    ownLines: readonly string[],
    mustInclude: readonly (readonly string[])[] = [],
  ): LineRejection | null {
    const clean = sanitizePlainText(text, MAX_CHAT_LENGTH * 4);
    if (clean.length === 0) return 'EMPTY';
    if (Array.from(clean).length > MAX_CHAT_LENGTH) return 'TOO_LONG';
    if (this.banned(clean) !== null) return 'BANNED';
    if (ownLines.some((own) => similarity(own, clean) >= NEAR_DUPLICATE)) return 'REPEAT';
    if (!meetsPhraseGroups(clean, mustInclude)) return 'MISSING_BEAT';
    return null;
  }

  private async generate(turn: InfiltratorTurn): Promise<string | null> {
    const { client, maxCalls, timeoutMs } = this.options;
    if (!client) {
      this.emit(turn.turnId, 'NO_CLIENT');
      return null;
    }
    if (this.calls >= maxCalls) {
      this.emit(turn.turnId, 'BUDGET_SPENT');
      return null;
    }
    this.calls++;
    const abort = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      abort.abort();
    }, timeoutMs);
    try {
      const response = await client.messages.parse(
        {
          model: this.options.model,
          max_tokens: 2048,
          system: [{ type: 'text', text: this.system, cache_control: { type: 'ephemeral' } }],
          output_config: { effort: this.options.effort, format: zodOutputFormat(Reply) },
          messages: [{ role: 'user', content: turnPrompt(turn) }],
        },
        // One attempt: a retry would land long after the moment has passed.
        { timeout: timeoutMs, maxRetries: 0, signal: abort.signal },
      );
      if (response.stop_reason === 'refusal') {
        this.emit(turn.turnId, 'REFUSAL');
        return null;
      }
      if (response.stop_reason !== 'end_turn' || !response.parsed_output) {
        this.emit(turn.turnId, 'BAD_STOP', { detail: String(response.stop_reason) });
        return null;
      }
      return response.parsed_output.text;
    } catch (error) {
      if (timedOut || error instanceof Anthropic.APIConnectionTimeoutError) {
        this.emit(turn.turnId, 'TIMEOUT');
      } else {
        this.emit(turn.turnId, 'ERROR', { detail: errorName(error) });
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private emit(turnId: number, outcome: VoiceOutcome, extra: Partial<VoiceEvent> = {}): void {
    this.options.onEvent?.({ turnId, outcome, ...extra });
  }
}

function sanitizeLine(text: string): string {
  return sanitizePlainText(text, MAX_CHAT_LENGTH);
}

function errorName(error: unknown): string {
  if (error instanceof Anthropic.APIError) return `${error.constructor.name} ${error.status ?? ''}`;
  return error instanceof Error ? error.constructor.name : 'unknown';
}
