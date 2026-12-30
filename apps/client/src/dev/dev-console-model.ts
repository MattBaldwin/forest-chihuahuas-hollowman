import { parseDevLine, type Intent, type IntentResultMessage, type SimEvent } from '@fch/protocol';

/** One printed line of the console: what was typed, an answer, or a refusal. */
export interface ConsoleLine {
  kind: 'INPUT' | 'OUTPUT' | 'ERROR';
  text: string;
}

/** The most lines the console keeps. */
export const CONSOLE_MAX_LINES = 200;
/** The most typed lines the console remembers for ↑ and ↓. */
export const CONSOLE_MAX_HISTORY = 50;

/** Why the authority refused a command, when it says no more itself. */
const REFUSALS: Readonly<Record<string, string>> = {
  DEV_MODE_OFF: 'this game was not started in dev mode',
  UNSUPPORTED_INTENT: 'the authority has no console',
  NOT_IN_GAME: 'not in a game',
};

/**
 * The developer console's text (#30): what was typed, its history for ↑ and ↓, and the
 * authority's answers. Holds no game state and decides nothing: a command is sent as a
 * `DEV_COMMAND` intent, and what happened is what the authority says.
 */
export class DevConsoleModel {
  lines: ConsoleLine[] = [];
  private readonly history: string[] = [];
  private recall = -1;
  /** Requests sent and not yet answered, by request id. */
  private readonly waiting = new Set<number>();

  /**
   * A line typed and entered. Returns whether it was sent: `send` posts the intent and returns
   * its request id, or null when there is no game to send it to.
   */
  submit(line: string, send: (intent: Intent) => number | null): boolean {
    const typed = line.trim();
    if (!typed) return false;
    this.history.push(typed);
    if (this.history.length > CONSOLE_MAX_HISTORY) this.history.shift();
    this.recall = -1;
    this.print('INPUT', `> ${typed}`);
    const command = parseDevLine(typed);
    if (!command) {
      this.print('ERROR', 'not a command (try help)');
      return false;
    }
    const id = send({ type: 'DEV_COMMAND', ...command });
    if (id === null) {
      this.print('ERROR', REFUSALS.NOT_IN_GAME as string);
      return false;
    }
    this.waiting.add(id);
    return true;
  }

  /** The authority's events: print each command's answer. */
  receive(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type !== 'DEV_OUTPUT') continue;
      for (const text of e.text.split('\n')) this.print(e.ok ? 'OUTPUT' : 'ERROR', text);
    }
  }

  /**
   * An intent was answered. A refusal the command could not explain itself (no dev mode, no
   * console at all) is printed here; the rest already came as `DEV_OUTPUT`.
   */
  result(r: IntentResultMessage): void {
    if (!this.waiting.delete(r.requestId) || r.ok) return;
    const why = r.reason === undefined ? undefined : REFUSALS[r.reason];
    if (why) this.print('ERROR', why);
  }

  /** ↑ (`-1`) or ↓ (`+1`) through what was typed; the line to show, '' past the newest. */
  browse(step: -1 | 1): string {
    if (this.history.length === 0) return '';
    const last = this.history.length - 1;
    if (this.recall === -1) this.recall = step === -1 ? last : -1;
    else this.recall = Math.min(last + 1, Math.max(0, this.recall + step));
    if (this.recall === -1 || this.recall > last) {
      this.recall = -1;
      return '';
    }
    return this.history[this.recall] as string;
  }

  private print(kind: ConsoleLine['kind'], text: string): void {
    this.lines = [...this.lines, { kind, text }].slice(-CONSOLE_MAX_LINES);
  }
}
