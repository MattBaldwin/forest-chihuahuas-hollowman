import { createRng, type Rng, type Seed } from '@fch/shared';
import {
  InfiltratorArcType,
  InfiltratorPersonaType,
  type ContentRegistry,
  type InfiltratorArcDef,
  type InfiltratorPersonaDef,
  type InfiltratorStageDef,
} from '@fch/content';
import {
  MAX_DISPLAY_NAME_LENGTH,
  normalizeDisplayName,
  type ChatStyle,
  type Phase,
  type SimEvent,
} from '@fch/protocol';
import type { Comms } from '../comms/comms';
import { defaultContent } from '../content';
import { DEFAULT_INFILTRATOR, type InfiltratorConfig } from './config';
import { meetsPhraseGroups, normalizeForMatch, phraseMatcher } from './phrases';

/**
 * The Hollowman in text chat (#230; bible: Generated dialogue). Every rule lives here, pure and
 * seeded: which stage of his arc he is in and when it moves on, when he may speak (gaps, a cap
 * per stage), which player line he answers, which tell he works in and which fallback line is
 * next. The server only writes the words for a turn this class asks for (`update` returns a
 * `InfiltratorTurn`), and hands them back (`deliver`), which emits an ordinary `CHAT_MESSAGE`.
 *
 * Like `Comms`, the room owns it and feeds it time and game context; nothing here reads a clock.
 * Stages are content (`infiltrator-arc`): this class knows none by name.
 *
 * Safety rules that are rules: a player line showing real distress silences him for the rest of
 * the session (pending turns are dropped), and he is off entirely unless the room enables him.
 */

/** A chat line as the rules keep it. */
export interface ChatLine {
  messageId: number;
  playerId: string;
  displayName: string;
  text: string;
}

/** Where the game is: the room passes it on every update. */
export interface InfiltratorContext {
  /** The authority's wall clock (the same one comms uses), ms. */
  nowMs: number;
  tick: number;
  /** 1-based day; Night N belongs to day N. */
  day: number;
  phase: Phase;
  /** The shared camp's tier (1 until camp tiers exist). */
  campTier: number;
}

/** A turn the server should write words for. */
export interface InfiltratorTurn {
  turnId: number;
  /** The stage's key (`LURKER`, ...), and its brief for the prompt. */
  stage: string;
  brief: string;
  /** A tell to work in, drawn without replacement (null once the stage's are used up). */
  tell: string | null;
  /** The player line he answers (null: he speaks unprompted, or on entering the stage). */
  replyTo: ChatLine | null;
  /** The last player lines, oldest first (untrusted data for the prompt). */
  recent: ChatLine[];
  /** His own last lines, oldest first (so he does not repeat himself). */
  ownLines: string[];
  /** The line to use if no generated one is good (null: none left; he stays silent). */
  fallback: string | null;
  /**
   * A beat this line must land (a stage's first line, when the stage has one): what to say, and
   * the phrase groups the line must carry (one phrase from each). A line without them is not
   * said; the turn's fallback, which carries them, is.
   */
  beat: { brief: string; mustInclude: string[][] } | null;
  /** Who he is in chat right now. */
  speaker: { playerId: string; displayName: string };
  /** A short game summary for the prompt ("Night 3. Camp tier 1."). */
  situation: string;
}

/** Where the words for a turn came from. */
export type TurnSource = 'MODEL' | 'FALLBACK';

/** For tests and diagnostics. */
export interface InfiltratorState {
  enabled: boolean;
  silenced: boolean;
  stage: string;
  stageIndex: number;
  linesInStage: number;
  totalLines: number;
  reactions: number;
  pendingTurn: number | null;
  speaker: { playerId: string; displayName: string };
}

/** The persona fields the rules need. */
export type InfiltratorPersonaRules = Pick<
  InfiltratorPersonaDef,
  'revealName' | 'usernames' | 'reactionPhrases' | 'distressPhrases'
>;

/** A player-like session id: 9 characters, like the server's (nanoid alphabet). */
const ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

interface Pending extends ChatLine {
  /** It counts as reacting to him (weighted up when he picks what to answer). */
  reaction: boolean;
}

export class Infiltrator {
  private readonly config: InfiltratorConfig;
  private readonly stages: readonly InfiltratorStageDef[];
  private readonly persona: InfiltratorPersonaRules;
  private readonly isReaction: (text: string) => string | null;
  private readonly isDistress: (text: string) => string | null;
  private readonly rng: Rng;
  private readonly playerId: string;
  private readonly username: string;

  private enabledValue = false;
  private silencedValue = false;
  private stageIndex = 0;
  private stageEnteredMs: number | null = null;
  /** When the next stage's conditions first held, and the seeded wait after that. */
  private nextReadyAtMs: number | null = null;
  private linesInStage = 0;
  private totalLines = 0;
  private reactions = 0;
  private lastLineMs = Number.NEGATIVE_INFINITY;
  /** A player line arrived since his last line (or since the stage began). */
  private heardSinceLine = false;
  private entryDue = false;
  private nextTurnId = 1;
  private pending: number | null = null;
  private recent: ChatLine[] = [];
  private own: string[] = [];
  /** Player lines he decided to answer, not answered yet. */
  private candidates: Pending[] = [];
  private tellBag: string[] = [];
  private fallbackBag: string[] = [];
  private entryBag: string[] = [];
  /** The open turn is the stage's first line and carries its beat. */
  private pendingBeat = false;

  constructor(
    arc: Pick<InfiltratorArcDef, 'stages'>,
    persona: InfiltratorPersonaRules,
    seed: Seed,
    config: Partial<InfiltratorConfig> = {},
  ) {
    this.config = { ...DEFAULT_INFILTRATOR, ...config };
    this.stages = arc.stages;
    this.persona = persona;
    this.isReaction = phraseMatcher(persona.reactionPhrases);
    this.isDistress = phraseMatcher(persona.distressPhrases);
    this.rng = createRng(seed).fork('infiltrator');
    const idRng = this.rng.fork('id');
    this.playerId = Array.from({ length: 9 }, () => idRng.pick([...ID_ALPHABET])).join('');
    this.username = generateUsername(persona.usernames, this.rng.fork('username'));
    this.enterStage(0);
  }

  /** The room turns him on when a game starts with "The Hollowman listens" on, and off. */
  setEnabled(enabled: boolean): void {
    this.enabledValue = enabled;
  }

  get enabled(): boolean {
    return this.enabledValue;
  }

  /** True for the rest of the session once a player showed real distress. */
  get silenced(): boolean {
    return this.silencedValue;
  }

  /** His chat player id (never a real player's). */
  get speakerId(): string {
    return this.playerId;
  }

  /**
   * A chat event went out. Player lines are remembered (for context and to answer), checked for
   * distress (silence for good) and reactions to him (a stage trigger). Nothing is kept while he
   * is off: chat is only gathered for him while the room has him on.
   */
  observe(event: SimEvent): void {
    if (event.type !== 'CHAT_MESSAGE' || !this.enabledValue || this.silencedValue) return;
    if (event.playerId === this.playerId) return;
    if (this.isDistress(event.text)) {
      this.silence();
      return;
    }
    const line: ChatLine = {
      messageId: event.messageId,
      playerId: event.playerId,
      displayName: event.displayName,
      text: event.text,
    };
    this.recent = [...this.recent, line].slice(-this.config.recentLines);
    const reaction =
      this.isReaction(event.text) !== null || this.mentionsName(event.text, this.displayName());
    if (reaction) this.reactions++;
    if (!this.canSpeak()) return;
    this.heardSinceLine = true;
    const stage = this.stage();
    // Rolled once per line, so the same chat gets the same answers for a seed.
    if (this.rng.next() < stage.replyChance) {
      this.candidates = [...this.candidates, { ...line, reaction }].slice(
        -this.config.maxCandidates,
      );
    }
  }

  /**
   * Advance the arc and say whether he wants to speak now. At most one turn is open at a time:
   * nothing new is due until the server delivers (or drops) the open one.
   */
  update(ctx: InfiltratorContext): InfiltratorTurn | null {
    if (!this.enabledValue || this.silencedValue) return null;
    this.stageEnteredMs ??= ctx.nowMs;
    // The arc waits for an open turn, so a line always belongs to the stage that asked for it.
    if (this.pending !== null) return null;
    this.advance(ctx);
    const stage = this.stage();
    if (this.linesInStage >= stage.maxLines) return null;
    if (ctx.nowMs - this.lastLineMs < stage.minGapSeconds * 1000) return null;
    const since = ctx.nowMs - Math.max(this.lastLineMs, this.stageEnteredMs);
    const unprompted =
      stage.unpromptedSeconds !== undefined &&
      this.heardSinceLine &&
      since >= stage.unpromptedSeconds * 1000;
    if (!this.entryDue && this.candidates.length === 0 && !unprompted) return null;

    const replyTo = this.entryDue ? null : this.pickCandidate();
    this.candidates = [];
    const beat = this.entryDue ? this.entryBeat(stage) : null;
    const turn: InfiltratorTurn = {
      turnId: this.nextTurnId++,
      stage: stage.key,
      brief: stage.brief,
      tell: this.tellBag.shift() ?? null,
      replyTo,
      recent: [...this.recent],
      ownLines: [...this.own],
      fallback: (beat ? this.entryBag[0] : this.fallbackBag[0]) ?? null,
      beat,
      speaker: { playerId: this.playerId, displayName: this.displayName() },
      situation: situation(ctx),
    };
    this.pending = turn.turnId;
    this.pendingBeat = beat !== null;
    return turn;
  }

  /**
   * The words for a turn (null: none; he stays quiet this time). Returns the chat event to send,
   * or null if the turn is no longer wanted (silenced, switched off, or not the open turn).
   * The gap before his next line starts now either way. A first line that misses its stage's
   * beat is replaced by one of the stage's entry lines, so the beat always lands.
   */
  deliver(
    turnId: number,
    text: string | null,
    source: TurnSource,
    at: { nowMs: number; tick: number },
    comms: Comms,
  ): SimEvent | null {
    if (turnId !== this.pending) return null;
    const beat = this.pendingBeat ? this.entryBeat(this.stage()) : null;
    this.pending = null;
    this.pendingBeat = false;
    this.lastLineMs = at.nowMs;
    if (text === null || !this.enabledValue || this.silencedValue) return null;
    if (beat && !meetsPhraseGroups(text, beat.mustInclude)) {
      const line = this.entryBag[0];
      if (line === undefined) return null;
      text = line;
      source = 'FALLBACK';
    }
    const event = comms.say(this.playerId, this.displayName(), text, at, this.style());
    if (!event || event.type !== 'CHAT_MESSAGE') return null;
    if (source === 'FALLBACK') {
      const bag = beat ? this.entryBag : this.fallbackBag;
      if (bag[0] === text) bag.shift();
    }
    this.linesInStage++;
    this.totalLines++;
    this.entryDue = false;
    this.heardSinceLine = false;
    this.own = [...this.own, event.text].slice(-this.config.ownLines);
    return event;
  }

  state(): InfiltratorState {
    return {
      enabled: this.enabledValue,
      silenced: this.silencedValue,
      stage: this.stage().key,
      stageIndex: this.stageIndex,
      linesInStage: this.linesInStage,
      totalLines: this.totalLines,
      reactions: this.reactions,
      pendingTurn: this.pending,
      speaker: { playerId: this.playerId, displayName: this.displayName() },
    };
  }

  private silence(): void {
    this.silencedValue = true;
    this.pending = null;
    this.pendingBeat = false;
    this.candidates = [];
    this.recent = [];
  }

  private stage(): InfiltratorStageDef {
    return this.stages[this.stageIndex]!;
  }

  /** The stage's entry beat, when it has one (content checks it comes whole). */
  private entryBeat(stage: InfiltratorStageDef): InfiltratorTurn['beat'] {
    if (!stage.entryBrief || !stage.entryMustInclude || !stage.entryLines) return null;
    return { brief: stage.entryBrief, mustInclude: stage.entryMustInclude };
  }

  private canSpeak(): boolean {
    return this.stage().maxLines > 0;
  }

  private displayName(): string {
    const name = this.stage().display.revealName ? this.persona.revealName : this.username;
    return normalizeDisplayName(name).slice(0, MAX_DISPLAY_NAME_LENGTH);
  }

  /** Absent until a stage shows a tell, so early messages match a player's exactly. */
  private style(): ChatStyle | undefined {
    const { name, text } = this.stage().display;
    return name === 'NONE' && text === 'NONE' ? undefined : { name, text };
  }

  private mentionsName(text: string, name: string): boolean {
    const key = normalizeForMatch(name);
    return key.length > 0 && ` ${normalizeForMatch(text)} `.includes(` ${key} `);
  }

  /** One stage at a time: gates, then any trigger, then the seeded wait. */
  private advance(ctx: InfiltratorContext): void {
    const next = this.stages[this.stageIndex + 1];
    if (!next) return;
    if (!this.entryHolds(next, ctx)) {
      this.nextReadyAtMs = null;
      return;
    }
    if (this.nextReadyAtMs === null) {
      const jitter = next.enter.jitterSeconds ?? 0;
      this.nextReadyAtMs = ctx.nowMs + (jitter > 0 ? this.rng.float(0, jitter * 1000) : 0);
    }
    if (ctx.nowMs < this.nextReadyAtMs) return;
    this.enterStage(this.stageIndex + 1, ctx.nowMs);
  }

  private entryHolds(stage: InfiltratorStageDef, ctx: InfiltratorContext): boolean {
    const e = stage.enter;
    const inStageMs = ctx.nowMs - (this.stageEnteredMs ?? ctx.nowMs);
    if (e.minSecondsInPrevious !== undefined && inStageMs < e.minSecondsInPrevious * 1000) {
      return false;
    }
    if (e.minLinesInPrevious !== undefined && this.linesInStage < e.minLinesInPrevious) {
      return false;
    }
    const triggers: boolean[] = [];
    if (e.minNight !== undefined) triggers.push(nightsBegun(ctx) >= e.minNight);
    if (e.minCampTier !== undefined) triggers.push(ctx.campTier >= e.minCampTier);
    if (e.minReactions !== undefined) triggers.push(this.reactions >= e.minReactions);
    return triggers.length === 0 || triggers.some(Boolean);
  }

  private enterStage(index: number, nowMs: number | null = null): void {
    this.stageIndex = index;
    this.stageEnteredMs = nowMs;
    this.nextReadyAtMs = null;
    this.linesInStage = 0;
    this.candidates = [];
    this.heardSinceLine = false;
    const stage = this.stage();
    this.entryDue = stage.speaksOnEntry && stage.maxLines > 0;
    const bags = this.rng.fork(`stage-${index}`);
    this.tellBag = bags.shuffle(stage.tells);
    this.fallbackBag = bags.shuffle(stage.fallbackLines);
    this.entryBag = bags.shuffle(stage.entryLines ?? []);
  }

  /** Lines that react to him weigh more; among the rest, newer weighs more. */
  private pickCandidate(): ChatLine | null {
    if (this.candidates.length === 0) return null;
    const entries = this.candidates.map((c, i) => ({
      value: c,
      weight: (c.reaction ? this.config.reactionWeight : 1) * (i + 1),
    }));
    const { reaction: _reaction, ...line } = this.rng.weighted(entries);
    return line;
  }
}

/** Nights that have begun: Night N begins with the NIGHT phase of day N. */
export function nightsBegun(ctx: { day: number; phase: Phase }): number {
  return ctx.phase === 'NIGHT' || ctx.phase === 'DAWN' ? ctx.day : ctx.day - 1;
}

function situation(ctx: InfiltratorContext): string {
  const when =
    ctx.phase === 'NIGHT'
      ? `Night ${ctx.day}`
      : `${ctx.phase.charAt(0)}${ctx.phase.slice(1).toLowerCase()} of day ${ctx.day}`;
  return `${when}. Camp tier ${ctx.campTier}.`;
}

/** A player-like name from the persona's patterns (seeded). */
export function generateUsername(usernames: InfiltratorPersonaDef['usernames'], rng: Rng): string {
  const pattern = rng.pick(usernames.patterns);
  return pattern.replace(/\{([a-z]+)\}/g, (_, slot: string) =>
    slot === 'n' ? String(rng.int(0, 9)) : rng.pick(usernames.words[slot] ?? ['x']),
  );
}

/** The arc a room runs: the content's default, or the one named. */
export function infiltratorArc(content: ContentRegistry, arcId?: string): InfiltratorArcDef {
  const arcs = content.all(InfiltratorArcType);
  const arc = arcId ? arcs.find((a) => a.id === arcId) : arcs.find((a) => a.default);
  if (!arc) throw new Error(`Unknown infiltrator arc ${arcId ?? '(default)'}`);
  return arc;
}

/** The persona an arc voices. */
export function infiltratorPersona(
  content: ContentRegistry,
  arc: InfiltratorArcDef,
): InfiltratorPersonaDef {
  const persona = content.get(InfiltratorPersonaType, arc.persona);
  if (!persona) throw new Error(`Unknown infiltrator persona ${arc.persona}`);
  return persona;
}

/** The game's Hollowman for a room: its arc (default unless named) and persona from content. */
export function createInfiltrator(
  seed: Seed,
  options: { content?: ContentRegistry; arcId?: string; config?: Partial<InfiltratorConfig> } = {},
): Infiltrator {
  const content = options.content ?? defaultContent();
  const arc = infiltratorArc(content, options.arcId);
  return new Infiltrator(arc, infiltratorPersona(content, arc), seed, options.config);
}
