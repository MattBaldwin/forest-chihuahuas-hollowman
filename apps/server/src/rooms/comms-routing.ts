import type { Intent } from '@fch/protocol';
import type { Comms, CommsResult, CommsTime, PingOrigin } from '@fch/sim';

/** What the room knows about the player sending a comms intent. */
export interface CommsSender {
  playerId: string;
  /** Their display name, as the lobby has it. */
  displayName: string;
  /** Where their body is, or null before the game starts. */
  origin: () => PingOrigin | null;
}

/**
 * Hand a `CHAT` or `PING` intent to the comms rules (#87). Null for any other intent. The rules
 * decide everything; the room only routes and sends the resulting events out.
 */
export function routeCommsIntent(
  comms: Comms,
  sender: CommsSender,
  intent: Intent,
  time: CommsTime,
): CommsResult | null {
  switch (intent.type) {
    case 'CHAT':
      return comms.chat(sender.playerId, sender.displayName, intent.text, time);
    case 'PING':
      return comms.ping(sender.playerId, sender.origin(), intent, time);
    default:
      return null;
  }
}
