import type { Intent, InputCommand } from '@fch/protocol';
import { netMeter, type NetMeter } from '../engine/perf/net-meter';
import type { GameTransport } from './transport';

/**
 * Counts the protocol messages a transport sends and receives, for the stats overlay's network
 * rates (#156). A pass-through decorator: it changes no message and no timing, and the meter
 * counts only while something reads it.
 */
export function meterTransport(inner: GameTransport, meter: NetMeter = netMeter): GameTransport {
  const down =
    <T>(subscribe: (h: (m: T) => void) => () => void) =>
    (handler: (m: T) => void) =>
      subscribe((m) => {
        meter.message('down', m);
        handler(m);
      });
  return {
    connect: () => inner.connect(),
    sendInput(commands: readonly InputCommand[]) {
      if (commands.length > 0) meter.message('up', { type: 'INPUT', commands });
      inner.sendInput(commands);
    },
    sendIntent(intent: Intent) {
      const id = inner.sendIntent(intent);
      meter.message('up', { type: 'INTENT', requestId: id, intent });
      return id;
    },
    onSnapshot: down((h) => inner.onSnapshot(h)),
    onEvent: down((h) => inner.onEvent(h)),
    onIntentResult: down((h) => inner.onIntentResult(h)),
    onLobby: down((h) => inner.onLobby(h)),
    onConnectionChange: (h) => inner.onConnectionChange(h),
    onDisconnect: (h) => inner.onDisconnect(h),
    disconnect: () => inner.disconnect(),
  };
}
