/**
 * The developer console (#30). A command typed in the console (`phase set NIGHT`, `tp 10 -4`,
 * `seed`) goes to the authority as a `DEV_COMMAND` intent, like any other request: the server (or
 * the single-player worker) runs it only in a game started in dev mode, and answers the player who
 * typed it with a private `DEV_OUTPUT` event. Clients never apply a command themselves.
 *
 * Extending: add fields and values; never rename or remove one in parallel mode.
 */

declare module './intent' {
  interface IntentPayloads {
    /**
     * Run a console command: `name` (lowercase, as registered) with its words as `args`.
     * Fails with `DEV_MODE_OFF` in a game not started in dev mode, `UNKNOWN_COMMAND`, or
     * `BAD_ARGS` (the command says why in its `DEV_OUTPUT`).
     */
    DEV_COMMAND: { name: string; args: string[] };
  }
}

declare module './messages' {
  interface SimEventPayloads {
    /**
     * A console command's answer, for the console to print: `command` is what ran (or was
     * refused), `ok` whether it did. Private: `audience` is the player who typed it.
     */
    DEV_OUTPUT: { command: string; ok: boolean; text: string };
  }
}

/** Why a `DEV_COMMAND` failed (the intent result's `reason`). */
export const DEV_COMMAND_REASONS = ['DEV_MODE_OFF', 'UNKNOWN_COMMAND', 'BAD_ARGS'] as const;
export type DevCommandReason = (typeof DEV_COMMAND_REASONS)[number];

/** The longest console line sent, and the most words after the command's name. */
export const DEV_LINE_MAX_LENGTH = 200;
export const DEV_ARGS_MAX = 8;
/** A command's name: lowercase letters, digits and dashes, starting with a letter. */
export const DEV_COMMAND_NAME = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * A typed console line as a `DEV_COMMAND` payload, or null for an empty or malformed line. Words
 * are split on whitespace; the name is lowercased (`Phase set NIGHT` runs `phase`), the
 * arguments are kept as typed.
 */
export function parseDevLine(line: string): { name: string; args: string[] } | null {
  if (typeof line !== 'string' || line.length > DEV_LINE_MAX_LENGTH) return null;
  const words = line.trim().split(/\s+/).filter(Boolean);
  const name = words.shift()?.toLowerCase();
  if (!name || !DEV_COMMAND_NAME.test(name) || words.length > DEV_ARGS_MAX) return null;
  return { name, args: words };
}

/**
 * An untrusted `DEV_COMMAND` payload checked: the name is a command name, the arguments at most
 * `DEV_ARGS_MAX` strings, together no longer than a console line. Null when it is not.
 */
export function sanitizeDevCommand(raw: unknown): { name: string; args: string[] } | null {
  const r = raw as { name?: unknown; args?: unknown } | null;
  if (typeof r?.name !== 'string' || !DEV_COMMAND_NAME.test(r.name)) return null;
  if (!Array.isArray(r.args) || r.args.length > DEV_ARGS_MAX) return null;
  if (!r.args.every((a): a is string => typeof a === 'string' && a.length > 0)) return null;
  if (r.name.length + r.args.reduce((n, a) => n + 1 + a.length, 0) > DEV_LINE_MAX_LENGTH) {
    return null;
  }
  return { name: r.name, args: [...r.args] };
}
