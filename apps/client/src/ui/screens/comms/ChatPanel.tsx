import { MAX_CHAT_LENGTH, type GameMode } from '@fch/protocol';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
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
import { createPortal } from 'react-dom';
import { dispatchIntent, useGameState } from '../../../state/game-store';
import { viewStore } from '../../../state/view-store';
import { isTyping } from '../inventory/open';
import { ChatIcon } from './comms-icons';
import styles from './comms.module.css';
import { CommsNotice } from './CommsNotice';

/** Lines the closed in-game log shows, and how long each stays before fading (ms). */
const HUD_LINES = 5;
/** With touch controls the idle feed is compact (#296 round 3): at most this many lines. */
export const TOUCH_FEED_LINES = 2;
const HUD_LINE_MS = 12_000;
/**
 * With touch controls a line stays a few seconds, then fades (#296 round 5 review: the feed sat
 * over the game too long and too heavy).
 */
export const TOUCH_LINE_MS = 6_000;
/** How long a line takes to fade out (matches the CSS transition). */
const FADE_MS = 2_000;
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
/**
 * The lines the idle in-game log shows: the newest few that are still fresh. With touch controls
 * (`compact`) it is a two-line feed (#296 round 3).
 */
export function idleLines(
  messages: readonly ChatEntry[],
  now: number,
  compact: boolean,
): readonly ChatEntry[] {
  return messages
    .slice(compact ? -TOUCH_FEED_LINES : -HUD_LINES)
    .filter((m) => now - m.receivedAt < (compact ? TOUCH_LINE_MS : HUD_LINE_MS));
}

export function HudChat({
  dock,
  dockSlot = null,
}: {
  dock?: ReactNode;
  /** Where the chat and ping buttons go instead of the dock (the touch top-right row). */
  dockSlot?: HTMLElement | null;
}) {
  const messages = useComms((s) => s.messages);
  const open = useComms((s) => s.chatOpen);
  const me = useGameState((s) => s.localPlayerId);
  const now = useNow(open ? null : 1000);
  useChatKey();
  const panel = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardRoom(panel, open);
  const shown = open ? messages : idleLines(messages, now, dockSlot !== null);
  const buttons = (
    <div className={dockSlot ? `${styles.dock} ${styles.dockRound}` : styles.dock}>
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
  );
  const room: CSSProperties | undefined = keyboard
    ? ({
        ['--keyboard-inset' as string]: `${keyboard.inset}px`,
        ['--visible-height' as string]: `${keyboard.height}px`,
      } as CSSProperties)
    : undefined;
  return (
    <div
      ref={panel}
      className={styles.hud}
      style={room}
      data-open={open}
      data-feed={dockSlot ? 'top' : 'dock'}
      data-testid="chat-panel"
    >
      {shown.length > 0 && (
        <ChatLog
          // A fresh log each time it opens or closes: opening always starts at the newest line.
          key={open ? 'open' : 'idle'}
          messages={shown}
          me={me}
          className={open ? styles.hudLogOpen : styles.hudLog}
          fadeFrom={open ? undefined : now}
          lifeMs={dockSlot ? TOUCH_LINE_MS : HUD_LINE_MS}
        />
      )}
      {open ? (
        <ChatInput autoFocus onDone={() => setChatOpen(false)} compact />
      ) : dockSlot ? (
        createPortal(buttons, dockSlot)
      ) : (
        buttons
      )}
    </div>
  );
}

/** How close to the bottom (px) still counts as reading the newest line. */
const BOTTOM_SLACK = 8;

/** Whether a scrolled log shows its newest line (within `BOTTOM_SLACK`). */
export function atBottom(el: { scrollTop: number; scrollHeight: number; clientHeight: number }) {
  return el.scrollHeight - el.clientHeight - el.scrollTop <= BOTTOM_SLACK;
}

/**
 * What a new line does to the log (#238): a reader at the newest line follows it down; one who
 * scrolled up to read history stays put and is told there is something new.
 */
export function onNewLine(following: boolean): { scroll: boolean; unseen: boolean } {
  return following ? { scroll: true, unseen: false } : { scroll: false, unseen: true };
}

export function ChatLog({
  messages,
  me,
  className,
  fadeFrom,
  lifeMs = HUD_LINE_MS,
}: {
  messages: readonly ChatEntry[];
  me: string | null;
  className: string | undefined;
  /** With a time, lines fade over the last part of their stay (the idle in-game log). */
  fadeFrom?: number | undefined;
  /** How long an idle line stays, fade included (ms). */
  lifeMs?: number;
}) {
  const list = useRef<HTMLOListElement>(null);
  // Whether the reader is at the newest line; a log starts there.
  const following = useRef(true);
  const [unseen, setUnseen] = useState(false);
  const last = messages.at(-1)?.messageId;
  const toBottom = () => {
    const el = list.current;
    // The log's own scroll only, never the page's.
    if (el) el.scrollTop = el.scrollHeight;
    following.current = true;
    setUnseen(false);
  };
  // Before paint, so the log never shows a frame scrolled above the newest line.
  useLayoutEffect(() => {
    const step = onNewLine(following.current);
    if (step.scroll) toBottom();
    else if (step.unseen) setUnseen(true);
  }, [last]);
  // The log's height changes under it (the phone keyboard opening, the window resizing): keep a
  // reader who was at the newest line there.
  useEffect(() => {
    const el = list.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => {
      if (following.current) el.scrollTop = el.scrollHeight;
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // The idle feed (#296 round 4): a line that would be cut off at the top of its room is left out
  // whole, oldest first, never drawn half there. Run after every render (it re-renders each
  // second while idle), so a line comes back when there is room again.
  useLayoutEffect(() => {
    const el = list.current;
    if (fadeFrom === undefined || !el) return;
    const items = Array.from(el.children) as HTMLElement[];
    for (const li of items) li.style.removeProperty('display');
    el.scrollTop = el.scrollHeight;
    for (const li of items.slice(0, -1)) {
      if (li.getBoundingClientRect().top >= el.getBoundingClientRect().top - 0.5) break;
      li.style.display = 'none';
      el.scrollTop = el.scrollHeight;
    }
  });
  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    following.current = atBottom(el);
    if (following.current) setUnseen(false);
  };
  return (
    <>
      <ol
        ref={list}
        className={className}
        onScroll={onScroll}
        aria-live="polite"
        aria-label="Chat messages"
        data-testid="chat-log"
        // Every line on its way out: the feed's shared backing fades with them (#296 round 6).
        data-fading={
          fadeFrom !== undefined &&
          messages.every((m) => fadeFrom - m.receivedAt > lifeMs - FADE_MS)
        }
      >
        {messages.map((m) => {
          const age = fadeFrom === undefined ? 0 : fadeFrom - m.receivedAt;
          const fading = age > lifeMs - FADE_MS;
          return (
            <li
              key={m.messageId}
              className={styles.line}
              data-self={m.playerId === me}
              data-fading={fading}
              data-name-effect={m.style?.name}
              data-text-effect={m.style?.text}
              data-testid="chat-line"
              data-guide-clear
            >
              <span className={styles.author}>{m.displayName}</span>
              <span className={styles.text}>{m.text}</span>
            </li>
          );
        })}
      </ol>
      {unseen && <NewMessages onClick={toBottom} />}
    </>
  );
}

/** Shown while a reader is scrolled up and a line has arrived below: jumps to the newest. */
export function NewMessages({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className={`ui-interactive ${styles.newMessages}`}
      onClick={onClick}
      // Keep focus (and the phone keyboard) in the chat input.
      onMouseDown={(e) => e.preventDefault()}
      data-testid="chat-new-messages"
    >
      New messages ↓
    </button>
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

/** The part of the screen a player can see, in layout-viewport pixels (`window.visualViewport`). */
export interface VisibleArea {
  offsetTop: number;
  height: number;
}

/** Space kept between the lifted chat and the top of the keyboard, px. */
const KEYBOARD_GAP = 16;

/**
 * How far to lift the chat panel, whose bottom rests at `restBottom` (layout-viewport px, before
 * any lift), so it sits above the on-screen keyboard (#238). iOS (Safari, and Chrome, which uses
 * WebKit) doesn't shrink the layout viewport for the keyboard, only the visual viewport: without
 * this the chat input can be behind the keyboard. A panel already clear of it (the touch layout
 * docks it higher in portrait), or a browser that shrinks the layout (Android, desktop), gets 0.
 */
export function keyboardInset(restBottom: number, visible: VisibleArea): number {
  return Math.max(0, Math.round(restBottom + KEYBOARD_GAP - (visible.offsetTop + visible.height)));
}

/** While `active`, follow `window.visualViewport`: the lift for `el`'s panel and the visible height. */
function useKeyboardRoom(
  el: RefObject<HTMLElement | null>,
  active: boolean,
): { inset: number; height: number } | null {
  const [room, setRoom] = useState<{ inset: number; height: number } | null>(null);
  // The lift applied now: the panel's resting bottom is where it is drawn plus this.
  const applied = useRef(0);
  applied.current = room?.inset ?? 0;
  useLayoutEffect(() => {
    const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
    if (!active || !vv) {
      setRoom(null);
      return;
    }
    const update = () => {
      const panel = el.current;
      if (!panel) return;
      const rest = panel.getBoundingClientRect().bottom + applied.current;
      const inset = keyboardInset(rest, vv);
      const height = Math.round(vv.height);
      setRoom((r) => (r && r.inset === inset && r.height === height ? r : { inset, height }));
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, [el, active]);
  return room;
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
