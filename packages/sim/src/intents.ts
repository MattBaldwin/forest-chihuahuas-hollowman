import type { IntentOf, IntentType } from '@fch/protocol';

/** The answer to an intent, sent back to the client as `INTENT_RESULT`. */
export type IntentOutcome = { ok: true } | { ok: false; reason: string };

/**
 * Sim-side handlers for in-game intents, keyed by intent type. Each feature exports its own
 * handlers object and `createSim` merges them, so a new intent is a new entry in a feature's
 * own file. `eid` is the acting player's entity. Payloads come from clients and are untrusted:
 * handlers validate every field before acting.
 */
export type IntentHandlers = {
  [K in IntentType]?: (eid: number, intent: IntentOf<K>) => IntentOutcome;
};
