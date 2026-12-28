import type { ClientMessage, ServerMessage } from '@fch/protocol';
import type { TickTimingSummary } from '@fch/sim';
import type { LocalGameOptions } from '../local-host';

/**
 * Messages between the main thread and the sim worker. Game traffic uses the same
 * `@fch/protocol` messages as multiplayer; only the lifecycle messages are worker-specific.
 * The worker is reused across games, so game traffic carries the id of the game it belongs to
 * and stale messages from a finished game are ignored.
 */
export type ToWorker =
  /**
   * First message to a new worker: the Rapier module the page compiled (shared, not copied; one
   * download and one compile per page, #161), or why it could not be loaded.
   */
  | { type: 'INIT'; rapier: WebAssembly.Module }
  | { type: 'INIT'; error: string }
  /**
   * Start a game. The worker generates the world from `options.seed` itself (#161): world data
   * is never posted to it.
   */
  | { type: 'START'; gameId: number; options: LocalGameOptions }
  | { type: 'STOP'; gameId: number }
  /** Time the sim's ticks and send PERF reports (only while the page's perf monitor is on). */
  | { type: 'PROFILE'; gameId: number; on: boolean }
  /** Pause or resume the game's ticks (single player: the inventory is open, #36). */
  | { type: 'PAUSE'; gameId: number; paused: boolean }
  /**
   * The page is alive (#406), every `ALIVE_EVERY_MS`. Without one for a while the worker holds
   * its messages, and then stops the world, until the page answers again.
   */
  | { type: 'ALIVE'; gameId: number }
  | { type: 'CLIENT'; gameId: number; message: ClientMessage };

export type FromWorker =
  /** The worker has loaded the sim and physics and can start a game. */
  | { type: 'READY' }
  /** Starting or running a game failed (e.g. the physics WASM could not initialize). */
  | { type: 'FATAL'; gameId: number; message: string }
  | { type: 'SERVER'; gameId: number; message: ServerMessage }
  /** The sim's tick timings over the last second (#156; shown in the stats overlay). */
  | { type: 'PERF'; gameId: number; timings: TickTimingSummary }
  /** Messages held while the page was silent, in order, to be published at once (#406). */
  | { type: 'BATCH'; gameId: number; messages: FromWorker[] };

/**
 * What to transfer rather than copy when posting `message`: a snapshot's bytes (ADR 0027), so
 * no structured clone of the world crosses `postMessage` each tick.
 */
export function transferables(message: FromWorker): Transferable[] {
  if (message.type === 'BATCH') return message.messages.flatMap(transferables);
  if (message.type === 'SERVER' && message.message.type === 'SNAPSHOT') {
    return [message.message.bytes.buffer as ArrayBuffer];
  }
  return [];
}
