/**
 * Chat and pings as this client knows them (#87). The authority decides everything: this store
 * only mirrors its `CHAT_MESSAGE`, `PING_*` events (from the game session) and the refusals of
 * this client's own `CHAT` / `PING` intents, and holds the chat and ping UI's open state.
 * Single player has no comms: nothing here is ever filled there, and the UI hides itself.
 */
import {
  MAX_CHAT_HISTORY,
  type ChatStyle,
  type IntentResultMessage,
  type PingView,
  type SimEvent,
} from '@fch/protocol';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export interface ChatEntry {
  messageId: number;
  playerId: string;
  displayName: string;
  text: string;
  /** How the line looks out of the ordinary (the Hollowman's tells, #230); usually absent. */
  style?: ChatStyle;
  /** Local time it arrived (`performance.now()`), for fading old lines in the HUD. */
  receivedAt: number;
}

export interface PingEntry extends PingView {
  /** Local time it expires (`performance.now()`): arrival plus `remainingMs`. */
  expiresAt: number;
  /** Local time it arrived, for its entrance animation. */
  receivedAt: number;
}

/** The ping picker: closed, open (choose a type), or waiting for a tap on the world (touch). */
export type PingPickerState =
  { mode: 'CLOSED' } | { mode: 'PICKING' } | { mode: 'PLACING'; pingType: string };

export interface CommsState {
  messages: readonly ChatEntry[];
  pings: readonly PingEntry[];
  /** The in-game chat input is open (the lobby's is always open). */
  chatOpen: boolean;
  picker: PingPickerState;
  /** The newest refusal of this client's own chat or ping, for a short hint. */
  notice: { reason: string; at: number } | null;
}

export const INITIAL_COMMS_STATE: CommsState = {
  messages: [],
  pings: [],
  chatOpen: false,
  picker: { mode: 'CLOSED' },
  notice: null,
};

export const commsStore = createStore<CommsState>()(() => INITIAL_COMMS_STATE);

const COMMS_EVENTS = new Set<SimEvent['type']>([
  'CHAT_MESSAGE',
  'PING_PLACED',
  'PING_REMOVED',
  'PING_SYNC',
]);

/** Transport layer: mirror the comms events in a batch (others are ignored). */
export function applyCommsEvents(
  events: readonly SimEvent[],
  now: number = performance.now(),
): void {
  if (!events.some((e) => COMMS_EVENTS.has(e.type))) return;
  commsStore.setState((s) => {
    let messages = s.messages;
    let pings = s.pings.filter((p) => p.expiresAt > now);
    for (const e of events) {
      switch (e.type) {
        case 'CHAT_MESSAGE':
          if (messages.some((m) => m.messageId === e.messageId)) break;
          messages = [
            ...messages,
            {
              messageId: e.messageId,
              playerId: e.playerId,
              displayName: e.displayName,
              text: e.text,
              ...(e.style ? { style: e.style } : {}),
              receivedAt: now,
            },
          ].slice(-MAX_CHAT_HISTORY);
          break;
        case 'PING_PLACED':
          pings = [...pings.filter((p) => p.pingId !== e.ping.pingId), entry(e.ping, now)];
          break;
        case 'PING_REMOVED':
          pings = pings.filter((p) => p.pingId !== e.pingId);
          break;
        case 'PING_SYNC':
          pings = e.pings.filter((p) => p.remainingMs > 0).map((p) => entry(p, now));
          break;
        default:
          break;
      }
    }
    return { messages, pings };
  });
}

function entry(p: PingView, now: number): PingEntry {
  return { ...p, expiresAt: now + p.remainingMs, receivedAt: now };
}

/** Pings still live at `now` (expired ones are dropped here, as the authority drops them). */
export function livePings(now: number = performance.now()): readonly PingEntry[] {
  const { pings } = commsStore.getState();
  if (pings.every((p) => p.expiresAt > now)) return pings;
  const live = pings.filter((p) => p.expiresAt > now);
  commsStore.setState({ pings: live });
  return live;
}

/** The intent ids of this client's own chat and ping requests still waiting for an answer. */
const pending = new Set<number>();

/** UI: remember a chat or ping request, so its refusal can be shown. */
export function trackCommsRequest(requestId: number | null): void {
  if (requestId !== null) pending.add(requestId);
}

/** Transport layer: an intent was answered; refusals of comms requests become a notice. */
export function applyCommsResult(result: IntentResultMessage, now = performance.now()): void {
  if (!pending.delete(result.requestId)) return;
  if (!result.ok) commsStore.setState({ notice: { reason: result.reason ?? 'REFUSED', at: now } });
}

/** A new session: nothing carries over from the last one. */
export function resetComms(): void {
  pending.clear();
  commsStore.setState(INITIAL_COMMS_STATE, true);
}

export function setChatOpen(open: boolean): void {
  if (commsStore.getState().chatOpen !== open) commsStore.setState({ chatOpen: open });
}

export function setPicker(picker: PingPickerState): void {
  commsStore.setState({ picker });
}

export function useComms<T>(selector: (s: CommsState) => T): T {
  return useStore(commsStore, selector);
}
