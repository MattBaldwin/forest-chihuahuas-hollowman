import { ItemType } from '@fch/content';
import { useEffect, useState } from 'react';
import { gameContent } from '../../content';
import {
  pressInteract,
  useInteractionState,
  type ActiveChannel,
  type Learnt,
  type Notice,
  type PromptTarget,
} from '../../state/interaction-store';
import { ItemIcon } from './inventory/icons';
import styles from './InteractPrompt.module.css';

/** The ring's circumference (r = 20). */
const RING = 2 * Math.PI * 20;
/** How long a notice stays up, ms (matches the CSS fade). */
const NOTICE_MS = 2600;

/**
 * The interaction prompt (#34): what the player is looking at and how to use it, the channel's
 * progress, and a short notice of what came of it. The prompt is a real button, so a tap works
 * on touch screens with no keyboard; on a keyboard the interact key (E) does the same.
 */
export function InteractPrompt() {
  const prompt = useInteractionState((s) => s.prompt);
  const ahead = useInteractionState((s) => s.ahead);
  const channel = useInteractionState((s) => s.channel);
  const notice = useInteractionState((s) => s.notice);
  const learnt = useInteractionState((s) => s.learnt);
  const noticeShown = useFreshNotice(notice?.id ?? null);
  const learntShown = useFreshNotice(learnt?.id ?? null);
  return (
    <InteractPromptView
      prompt={prompt}
      ahead={ahead}
      channel={channel}
      notice={notice && noticeShown ? notice : null}
      learnt={learnt && learntShown ? learnt : null}
    />
  );
}

const itemDef = (itemId: string | undefined) =>
  itemId ? gameContent().get(ItemType, itemId) : undefined;

export interface InteractPromptViewProps {
  prompt: PromptTarget | null;
  /** The name of something to search ahead, still out of reach (#315). */
  ahead?: string | null;
  channel: ActiveChannel | null;
  /** The notice to show now (null once it has faded). */
  notice: Notice | null;
  /** Recipes just learnt, said near the top of the screen (null once faded). */
  learnt?: Learnt | null;
}

/** The prompt as a pure view of its state (tests render it directly). */
export function InteractPromptView({
  prompt,
  ahead = null,
  channel,
  notice,
  learnt = null,
}: InteractPromptViewProps) {
  const noticeDef = itemDef(notice?.itemId);
  return (
    <>
      {learnt && (
        <div key={learnt.id} className={styles.learnt} role="status" data-testid="recipes-learnt">
          <span className={styles.learntTitle}>
            {learnt.count > 1 ? 'New recipes' : 'New recipe'}
          </span>
          <span className={styles.learntWhere}>In Crafting</span>
        </div>
      )}
      <div className={styles.anchor}>
        {notice && (
          <div
            key={notice.id}
            className={styles.notice}
            data-tone={notice.tone}
            role="status"
            data-testid="interact-notice"
          >
            {noticeDef && (
              <span className={styles.noticeIcon}>
                <ItemIcon def={noticeDef} size={28} />
              </span>
            )}
            {notice.text}
          </div>
        )}
        {channel ? (
          <ChannelButton channel={channel} />
        ) : (
          prompt && (
            <button
              type="button"
              className={`ui-interactive ${styles.prompt}`}
              data-blocked={prompt.missingTool ? 'true' : 'false'}
              onClick={() => pressInteract()}
              aria-keyshortcuts="E"
              data-testid="interact-prompt"
            >
              <kbd className={styles.key}>E</kbd>
              <span className={styles.tap} aria-hidden="true">
                Tap
              </span>
              <span className={styles.label}>
                <span className={styles.verb}>{prompt.verb}</span> {prompt.name}
              </span>
              {prompt.missingTool && <span className={styles.need}>Needs a tool</span>}
            </button>
          )
        )}
        {ahead && !prompt && !channel && (
          <span className={styles.ahead} data-testid="interact-ahead">
            {ahead}
          </span>
        )}
      </div>
    </>
  );
}

function ChannelButton({ channel }: { channel: ActiveChannel }) {
  // The ring fills by CSS animation, started where the channel already is (it may have begun
  // a frame or two before this render).
  const elapsed = Math.max(0, performance.now() - channel.startedAt);
  return (
    <button
      type="button"
      className={`ui-interactive ${styles.prompt} ${styles.channel}`}
      onClick={() => pressInteract()}
      aria-label={`${channel.label}. Stop`}
      data-testid="interact-progress"
      data-item={channel.itemId}
    >
      {channel.itemId ? (
        // A craft (#362): the item it makes inside a larger ring.
        <span className={styles.ringBox} data-item="true">
          <ProgressRing channel={channel} elapsed={elapsed} />
          <span className={styles.ringItem} data-testid="channel-item">
            <ItemIcon def={itemDef(channel.itemId)} size={24} />
          </span>
        </span>
      ) : (
        // Anything else as on main (#362 review: no visible change outside crafting).
        <ProgressRing channel={channel} elapsed={elapsed} />
      )}
      <span className={styles.label}>{channel.label}</span>
      <span className={styles.stop}>
        <kbd className={styles.key}>E</kbd>
        <span className={styles.tap}>Tap</span> to stop
      </span>
    </button>
  );
}

/** Whether the notice with `id` is still within its time on screen. */
function useFreshNotice(id: number | null): boolean {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (id === null) return;
    setShown(id);
    const timer = setTimeout(() => setShown((s) => (s === id ? null : s)), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [id]);
  return id !== null && shown === id;
}

/** The ring that fills over a channel's time. */
function ProgressRing({ channel, elapsed }: { channel: ActiveChannel; elapsed: number }) {
  return (
    <svg className={styles.ring} viewBox="0 0 48 48" aria-hidden="true">
      <circle className={styles.track} cx="24" cy="24" r="20" />
      <circle
        key={channel.startedAt}
        className={styles.fill}
        cx="24"
        cy="24"
        r="20"
        strokeDasharray={RING}
        style={{
          animationDuration: `${channel.durationMs}ms`,
          animationDelay: `-${Math.min(elapsed, channel.durationMs)}ms`,
        }}
      />
    </svg>
  );
}
