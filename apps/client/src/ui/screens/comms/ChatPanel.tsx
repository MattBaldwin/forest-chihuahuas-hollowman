import { MAX_CHAT_LENGTH, type GameMode } from '@fch/protocol';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  commsStore,
  setChatOpen,
  trackCommsRequest,
  useComms,
  type ChatEntry,
} from '../../../comms/comms-store';
import { dispatchIntent, useGameState } from '../../../state/game-store';
import { viewStore } from '../../../state/view-store';
import { isTyping } from '../inventory/open';
import { ChatIcon } from './comms-icons';
import styles from './comms.module.css';
import { CommsNotice } from './CommsNotice';

/** Lines the closed in-game log shows, and how long each stays before fading (ms). */
const HUD_LINES = 5;
const HUD_LINE_MS = 12_000;
/** Show the character count once a message gets this close to the limit. */
const COUNT_FROM = MAX_CHAT_LENGTH - 30;

/**
 * Text chat (#87), multiplayer only (the parts hide themselves in single player). In the lobby it is a panel with its input always open; in
 * game a compact log at the bottom right that fades when idle, opened with Enter or T, or the
 * chat button on a touch screen. Text goes to the authority as a `CHAT` intent; it decides the
 * limits, and every line shown here came back from it (sanitized plain text, rendered as text).
 */
/** Chat and pings exist in multiplayer only (never in single player, or before WELCOME). */
export function commsVisible(mode: GameMode | null): boolean {
  return mode === 'MULTIPLAYER';
}

export function LobbyChat() {
  const mode = useGameState((s) => s.mode);
  if (!commsVisible(mode)) return null;
  return <LobbyChatView />;
}

function LobbyChatView() {
  const messages = useComms((s) => s.messages);
  const me = useGameState((s) => s.localPlayerId);
  const input = useRef<HTMLInputElement>(null);
  // Enter anywhere in the lobby (outside another field) jumps to the chat input.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Enter' || isTyping(e.target) || hasModifier(e)) return;
      if ((e.target as HTMLElement | null)?.closest?.('button, a, select')) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <section className={styles.lobby} aria-labelledby="lobby-chat" data-testid="chat-panel">
      <h2 id="lobby-chat" className={styles.lobbyHeading}>
        Chat
      </h2>
      <ChatLog messages={messages} me={me} className={styles.lobbyLog} />
      <ChatInput inputRef={input} />
      <CommsNotice placement="inline" />
    </section>
  );
}

/** The in-game chat; `dock` goes beside the chat button (the ping button). */
export function HudChat({ dock }: { dock?: ReactNode }) {
  const messages = useComms((s) => s.messages);
  const open = useComms((s) => s.chatOpen);
  const me = useGameState((s) => s.localPlayerId);
  const now = useNow(open ? null : 1000);
  useChatKey();
  const shown = open
    ? messages
    : messages.slice(-HUD_LINES).filter((m) => now - m.receivedAt < HUD_LINE_MS);
  return (
    <div className={styles.hud} data-open={open} data-testid="chat-panel">
      {shown.length > 0 && (
        <ChatLog
          messages={shown}
          me={me}
          className={open ? styles.hudLogOpen : styles.hudLog}
          fadeFrom={open ? undefined : now}
        />
      )}
      {open ? (
        <ChatInput autoFocus onDone={() => setChatOpen(false)} compact />
      ) : (
        <div className={styles.dock}>
          <button
            type="button"
            className={`ui-interactive ${styles.iconButton}`}
            onClick={() => openChat()}
            aria-label="Chat"
            aria-keyshortcuts="Enter T"
            data-testid="open-chat"
          >
            <ChatIcon />
            <span className={styles.buttonLabel}>Chat</span>
            <kbd className={styles.key}>Enter</kbd>
          </button>
          {dock}
        </div>
      )}
    </div>
  );
}

export function ChatLog({
  messages,
  me,
  className,
  fadeFrom,
}: {
  messages: readonly ChatEntry[];
  me: string | null;
  className: string | undefined;
  /** With a time, lines fade over the last part of their stay (the idle in-game log). */
  fadeFrom?: number | undefined;
}) {
  const list = useRef<HTMLOListElement>(null);
  const last = messages.at(-1)?.messageId;
  // Keep the newest line in view (the log's own scroll only, never the page's).
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last]);
  return (
    <ol
      ref={list}
      className={className}
      aria-live="polite"
      aria-label="Chat messages"
      data-testid="chat-log"
    >
      {messages.map((m) => {
        const age = fadeFrom === undefined ? 0 : fadeFrom - m.receivedAt;
        const fading = age > HUD_LINE_MS - 3000;
        return (
          <li
            key={m.messageId}
            className={styles.line}
            data-self={m.playerId === me}
            data-fading={fading}
            data-name-effect={m.style?.name}
            data-text-effect={m.style?.text}
            data-testid="chat-line"
          >
            <span className={styles.author}>{m.displayName}</span>
            <span className={styles.text}>{m.text}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function ChatInput({
  autoFocus,
  onDone,
  compact,
  inputRef,
}: {
  autoFocus?: boolean;
  /** Called after sending or on Escape (the in-game input closes). */
  onDone?: () => void;
  compact?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [text, setText] = useState('');
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus, ref]);
  const send = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (trimmed.length > 0) {
      trackCommsRequest(dispatchIntent({ type: 'CHAT', text: trimmed }));
      setText('');
    }
    onDone?.();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Keys typed here are text, never game shortcuts.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      setText('');
      onDone?.();
    }
  };
  const length = Array.from(text).length;
  return (
    <form
      className={`ui-interactive ${compact ? styles.formCompact : styles.form}`}
      onSubmit={send}
      data-testid="chat-form"
    >
      <input
        ref={ref}
        className={styles.input}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={compact ? () => text.length === 0 && onDone?.() : undefined}
        maxLength={MAX_CHAT_LENGTH}
        placeholder="Say something…"
        aria-label="Chat message"
        enterKeyHint="send"
        autoComplete="off"
        data-testid="chat-input"
      />
      {length >= COUNT_FROM && (
        <span className={styles.count} aria-live="polite">
          {MAX_CHAT_LENGTH - length}
        </span>
      )}
      <button type="submit" className={styles.send} data-testid="chat-send">
        Send
      </button>
    </form>
  );
}

function openChat(doc: Document = document): void {
  if (doc.pointerLockElement) doc.exitPointerLock();
  setChatOpen(true);
}

function hasModifier(e: globalThis.KeyboardEvent): boolean {
  return e.ctrlKey || e.metaKey || e.altKey;
}

/** Enter or T opens the in-game chat (not while typing elsewhere or in the inventory). */
function useChatKey(): void {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.code !== 'Enter' && e.code !== 'KeyT' && e.code !== 'NumpadEnter') return;
      if (e.repeat || hasModifier(e) || isTyping(e.target)) return;
      if (commsStore.getState().chatOpen) return;
      if ((e.target as HTMLElement | null)?.closest?.('button, a, select')) return;
      if (viewStore.getState().inventoryOpen) return;
      e.preventDefault();
      openChat();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      setChatOpen(false);
    };
  }, []);
}

/** `performance.now()`, refreshed every `everyMs` (null: not ticking). */
function useNow(everyMs: number | null): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (everyMs === null) return;
    setNow(performance.now());
    const id = setInterval(() => setNow(performance.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
