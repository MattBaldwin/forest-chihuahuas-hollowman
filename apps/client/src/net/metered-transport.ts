import type { Intent, InputCommand } from '@fch/protocol';
import { netMeter, type NetChannel, type NetMeter } from '../engine/perf/net-meter';
import type { GameTransport } from './transport';

/**
 * Counts the protocol messages a transport sends and receives, for the stats overlay's network
 * rates (#156). A pass-through decorator: it changes no message and no timing, and the meter
 * counts only while something reads it. Snapshots are not counted here: the transports count
 * their binary wire size as they decode them (`SnapshotReceiver`, ADR 0027).
 */
export function meterTransport(inner: GameTransport, meter: NetMeter = netMeter): GameTransport {
  const down =
    <T>(channel: NetChannel, subscribe: (h: (m: T) => void) => () => void) =>
    (handler: (m: T) => void) =>
      subscribe((m) => {
        if (meter.enabled) meter.message('down', channel, m);
        handler(m);
      });
  return {
    connect: () => inner.connect(),
    sendInput(commands: readonly InputCommand[]) {
      if (meter.enabled && commands.length > 0)
        meter.message('up', 'input', { type: 'INPUT', commands });
      inner.sendInput(commands);
    },
    sendIntent(intent: Intent) {
      const id = inner.sendIntent(intent);
      if (meter.enabled) meter.message('up', 'intent', { type: 'INTENT', requestId: id, intent });
      return id;
    },
    requestResync() {
      if (meter.enabled) meter.message('up', 'motion', { type: 'RESYNC' });
      inner.requestResync?.();
    },
    ...(inner.setPaused ? { setPaused: (paused: boolean) => inner.setPaused?.(paused) } : {}),
    onSnapshot: (h) => inner.onSnapshot(h),
    onEvent: down('event', (h) => inner.onEvent(h)),
    onIntentResult: down('intent-result', (h) => inner.onIntentResult(h)),
    onLobby: down('lobby', (h) => inner.onLobby(h)),
    onConnectionChange: (h) => inner.onConnectionChange(h),
    onDisconnect: (h) => inner.onDisconnect(h),
    disconnect: () => inner.disconnect(),
  };
}
