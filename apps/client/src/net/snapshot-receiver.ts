import {
  RosterView,
  SnapshotAssembler,
  SnapshotDecoder,
  TICK_MS,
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
 */
export class SnapshotReceiver {
  private readonly rosterView = new RosterView();
  private readonly assembler = new SnapshotAssembler(this.rosterView);
  private readonly decoder = new SnapshotDecoder();
  private readonly sendAck: (tick: number) => void;
  private readonly meter: NetMeter;
  private pendingAck: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(sendAck: (tick: number) => void, meter: NetMeter = netMeter) {
    this.sendAck = sendAck;
    this.meter = meter;
  }

  /** A binary snapshot. Returns it decoded, or null if it cannot be used (stale, no baseline). */
  snapshot(bytes: Uint8Array): SnapshotMessage | null {
    if (this.meter.enabled) this.meter.bytes('down', bytes.byteLength + SNAPSHOT_FRAMING_BYTES);
    let decoded;
    try {
      decoded = this.decoder.decode(bytes);
    } catch (error) {
      // A malformed message changes nothing; it is not acknowledged, so the next one is built
      // against a baseline this client has.
      console.warn('[net] could not decode a snapshot', error);
      return null;
    }
    if (!decoded) return null;
    this.pendingAck = decoded.tick;
    this.timer ??= setTimeout(() => this.flush(), TICK_MS);
    return this.assembler.assemble(decoded);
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
