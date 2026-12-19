import { MAX_INPUTS_PER_MESSAGE, type InputCommand } from '@fch/protocol';

/**
 * Keeps inputs until the authority acknowledges them. Each send carries the newest
 * `MAX_INPUTS_PER_MESSAGE` unacknowledged commands, so a lost message is covered by the next
 * one; the sim ignores seqs it already applied. Prediction (#17) replays `pending` too.
 */
export class InputSender {
  private readonly unacked: InputCommand[] = [];
  private acked = 0;

  /** Record a new command; returns the batch to send now. */
  push(command: InputCommand): InputCommand[] {
    if (command.seq > this.acked) this.unacked.push(command);
    // Bound memory if the authority stops acking (e.g. a stalled connection).
    if (this.unacked.length > MAX_PENDING_INPUTS)
      this.unacked.splice(0, this.unacked.length - MAX_PENDING_INPUTS);
    return this.unacked.slice(-MAX_INPUTS_PER_MESSAGE);
  }

  /** The authority applied every command up to `seq`. */
  ack(seq: number): void {
    if (seq <= this.acked) return;
    this.acked = seq;
    let drop = 0;
    while (drop < this.unacked.length && (this.unacked[drop] as InputCommand).seq <= seq) drop++;
    this.unacked.splice(0, drop);
  }

  get lastAcked(): number {
    return this.acked;
  }

  /** Commands sent but not yet acknowledged, oldest first. */
  get pending(): readonly InputCommand[] {
    return this.unacked;
  }
}

/** Two seconds of input at 20 Hz. */
export const MAX_PENDING_INPUTS = 40;
