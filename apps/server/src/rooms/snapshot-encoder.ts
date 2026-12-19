import { fullSnapshotMessage, type SnapshotMessage, type WorldSnapshot } from '@fch/protocol';

/**
 * Turns the sim's world snapshot into the message one client receives. The room keeps one
 * encoder per client so a delta encoder can remember what that client has acknowledged
 * (`baseTick`). Only full snapshots are sent today; a delta encoder can replace
 * `FullSnapshotEncoder` without touching the room or the client mirror, which already
 * applies deltas.
 */
export interface SnapshotEncoder {
  encode(snapshot: WorldSnapshot, ack: number): SnapshotMessage;
}

export class FullSnapshotEncoder implements SnapshotEncoder {
  encode(snapshot: WorldSnapshot, ack: number): SnapshotMessage {
    return fullSnapshotMessage(snapshot, ack);
  }
}
