import {
  RosterView,
  SnapshotAssembler,
  SnapshotDecoder,
  TICK_MS,
  WireVersionError,
  type MotionMessage,
  type RosterMessage,
  type SnapshotMessage,
} from '@fch/protocol';
import { netMeter, type NetMeter } from '../engine/perf/net-meter';

/**
 * Bytes Colyseus wraps a bytes message in: its message code and the type string `SNAPSHOT`
 * (msgpack). Counted by the stats overlay, so single player shows what multiplayer would cost.
 */
export const SNAPSHOT_FRAMING_BYTES = 10;

/**
 * The client end of the snapshot stream (ADR 0027), shared by both transports: decodes each
 * binary snapshot against the baseline it names, joins in the roster, and hands back the full
 * `SnapshotMessage` the rest of the client uses.
 *
 * Every decoded tick is acknowledged, so the authority can delta against it. The ack rides on the
 * next `INPUT` (`takeAck`); if no input goes out within a tick (a hidden tab sends none), it goes
 * on its own as an `ACK`. Either way at most one per tick, however many snapshots arrive at once.
 *
 * A `MOTION` (the player's exact motion, for prediction) is attached to the snapshot of its tick.
 * A snapshot from another protocol version is reported once (`onIncompatible`): the transport
 * ends the game with `VERSION_MISMATCH`, shown like any other connection error.
 */
export class SnapshotReceiver {
  private readonly rosterView = new RosterView();
  private readonly assembler = new SnapshotAssembler(this.rosterView);
  private readonly decoder = new SnapshotDecoder();
  private readonly sendAck: (tick: number) => void;
  private readonly meter: NetMeter;
  private pendingAck: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private motion: MotionMessage | null = null;
  private readonly onIncompatible: () => void;
  private incompatible = false;

  constructor(
    sendAck: (tick: number) => void,
    meter: NetMeter = netMeter,
    onIncompatible: () => void = () => {},
  ) {
    this.sendAck = sendAck;
    this.meter = meter;
    this.onIncompatible = onIncompatible;
  }

  /** A binary snapshot. Returns it decoded, or null if it cannot be used (stale, no baseline). */
  snapshot(bytes: Uint8Array): SnapshotMessage | null {
    if (this.meter.enabled) this.meter.bytes('down', bytes.byteLength + SNAPSHOT_FRAMING_BYTES);
    if (this.incompatible) return null;
    let decoded;
    try {
      decoded = this.decoder.decode(bytes);
    } catch (error) {
      if (error instanceof WireVersionError) {
        this.incompatible = true;
        this.onIncompatible();
        return null;
      }
      // A malformed message changes nothing; it is not acknowledged, so the next one is built
      // against a baseline this client has.
      console.warn('[net] could not decode a snapshot', error);
      return null;
    }
    if (!decoded) return null;
    this.pendingAck = decoded.tick;
    this.timer ??= setTimeout(() => this.flush(), TICK_MS);
    const message = this.assembler.assemble(decoded);
    if (this.motion && this.motion.tick <= decoded.tick) {
      if (this.motion.tick === decoded.tick) message.motion = this.motion.motion;
      this.motion = null;
    }
    return message;
  }

  /** The player's exact motion at a tick: joined to that tick's snapshot, which follows it. */
  exactMotion(message: MotionMessage): void {
    if (this.meter.enabled) this.meter.message('down', 'motion', message);
    this.motion = message;
  }

  roster(message: RosterMessage): void {
    if (this.meter.enabled) this.meter.message('down', 'roster', message);
    this.rosterView.apply(message);
  }

  /** The tick to acknowledge on an outgoing `INPUT`, if one is due (then not sent on its own). */
  takeAck(): number | undefined {
    const tick = this.pendingAck;
    this.pendingAck = null;
    return tick ?? undefined;
  }

  /** A new connection (reconnect): its stream starts from a keyframe and the full roster. */
  reset(): void {
    this.pendingAck = null;
    this.motion = null;
    this.decoder.reset();
    this.assembler.clear();
    this.rosterView.clear();
  }

  dispose(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pendingAck = null;
  }

  private flush(): void {
    this.timer = null;
    const tick = this.takeAck();
    if (tick !== undefined) this.sendAck(tick);
  }
}
