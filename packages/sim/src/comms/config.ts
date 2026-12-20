/**
 * Chat and ping limits (#87): the server enforces all of them; clients never decide. Agent's
 * choice, tunable here. Worst case on the wire: ten players each at the sustained rates send
 * about 0.5 chat + 0.67 ping events a second each, a few kbps shared by all, and only while
 * someone is actually spamming.
 */
export interface CommsConfig {
  /** Chat token bucket: messages that may be sent back to back... */
  chatBurst: number;
  /** ...and seconds for one more to become available. */
  chatRefillSeconds: number;
  /** The same text again from the same player within this many seconds is refused. */
  duplicateWindowSeconds: number;
  /** Ping token bucket: pings that may be placed back to back... */
  pingBurst: number;
  /** ...and seconds for one more to become available. */
  pingRefillSeconds: number;
  /** Live pings per player; placing another removes their oldest. */
  maxPingsPerPlayer: number;
  /** How far above or below the player a ping may be, metres. */
  maxPingRise: number;
}

export const DEFAULT_COMMS: Readonly<CommsConfig> = {
  chatBurst: 4,
  chatRefillSeconds: 2,
  duplicateWindowSeconds: 4,
  pingBurst: 3,
  pingRefillSeconds: 1.5,
  maxPingsPerPlayer: 3,
  maxPingRise: 40,
};
