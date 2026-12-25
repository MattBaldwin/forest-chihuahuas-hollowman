import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { tagPath, type TagSpot } from '../../camera/tag-place';
import { useInputMode } from '../../input/touch/input-mode';
import {
  pressInteract,
  useInteractionState,
  type ActiveChannel,
  type Notice,
  type PromptTarget,
} from '../../state/interaction-store';
import { setTagSize, useTagSpot } from '../../state/tag-store';
import styles from './InteractPrompt.module.css';

/** How long a notice stays up, ms (matches the CSS fade). */
const NOTICE_MS = 2600;

/**
 * The interaction prompt (#34), since #296 round 3 a small name tag tied to the object: on a
 * touch screen the Use button carries the verb (GATHER, SEARCH, PICK UP), so the tag only names
 * what it acts on, 12 to 20 pt above it with a pointer (`camera/tag-place.ts`). With a keyboard it
 * also shows the key and the verb. It is a real button: a tap on it works as one on Use. Below it
 * runs the channel's progress, and above, a short notice of what came of it.
 */
export function InteractPrompt() {
  const prompt = useInteractionState((s) => s.prompt);
  const channel = useInteractionState((s) => s.channel);
  const notice = useInteractionState((s) => s.notice);
  const noticeShown = useFreshNotice(notice?.id ?? null);
  const spot = useTagSpot();
  const touch = useInputMode() === 'TOUCH';
  return (
    <InteractPromptView
      prompt={prompt}
      channel={channel}
      notice={notice && noticeShown ? notice : null}
      spot={spot}
      touch={touch}
    />
  );
}

export interface InteractPromptViewProps {
  prompt: PromptTarget | null;
  channel: ActiveChannel | null;
  /** The notice to show now (null once it has faded). */
  notice: Notice | null;
  /** Where the tag goes, from the target's drawn outline (null: its default spot). */
  spot?: TagSpot | null;
  /** On a touch screen (Use carries the verb; no key). */
  touch?: boolean;
}

/** The prompt as a pure view of its state (tests render it directly). */
export function InteractPromptView({
  prompt,
  channel,
  notice,
  spot = null,
  touch = false,
}: InteractPromptViewProps) {
  const tag = channel ? (
    <ChannelTag channel={channel} />
  ) : (
    prompt && (
      <button
        type="button"
        className={`ui-interactive ${styles.prompt}`}
        data-blocked={prompt.missingTool ? 'true' : 'false'}
        data-touch={touch ? 'true' : 'false'}
        onClick={() => pressInteract()}
        aria-keyshortcuts="E"
        aria-label={`${prompt.verb} ${prompt.name}`}
        data-testid="interact-prompt"
      >
        {!touch && <kbd className={styles.key}>E</kbd>}
        <span className={styles.label}>
          {!touch && <span className={styles.verb}>{prompt.verb} </span>}
          {prompt.name}
        </span>
        {prompt.missingTool && <span className={styles.need}>Needs a tool</span>}
      </button>
    )
  );
  const noticeEl = notice && (
    <div
      key={notice.id}
      className={styles.notice}
      data-tone={notice.tone}
      role="status"
      data-testid="interact-notice"
    >
      {notice.text}
    </div>
  );
  // Placed on its object: the tag and its pointer drawn as one shape behind it.
  if (spot && tag) {
    return (
      <>
        <svg className={styles.shape} aria-hidden="true" data-testid="interact-tag-shape">
          <path
            d={tagPath(spot)}
            data-pointer={spot.pointer}
            data-kind={spot.kind}
            data-blocked={prompt?.missingTool ? 'true' : 'false'}
          />
        </svg>
        <MeasuredTag style={{ left: spot.left, top: spot.top }} kind={spot.kind}>
          {noticeEl}
          {tag}
        </MeasuredTag>
      </>
    );
  }
  // No tag on the object: with touch, Use says it all (and names it, #296 round 4); with a
  // keyboard, the usual spot. On touch the tag is still laid out, unseen, so the scene always
  // places it at its real size (an unmeasured tag guessed wide and found no room).
  return (
    <div className={styles.anchor}>
      {noticeEl}
      {!touch && tag && <MeasuredTag kind="DEFAULT">{tag}</MeasuredTag>}
      {touch && prompt && !channel && (
        <div className={styles.unseen} aria-hidden="true">
          <MeasuredTag kind="UNSEEN">
            <button type="button" className={styles.prompt} data-touch="true" tabIndex={-1}>
              <span className={styles.label}>{prompt.name}</span>
            </button>
          </MeasuredTag>
        </div>
      )}
    </div>
  );
}

/** The tag's box: measured, so the scene places it at its real size. */
function MeasuredTag({
  children,
  style,
  kind,
}: {
  children: ReactNode;
  style?: CSSProperties;
  kind: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tag = ref.current?.querySelector('button');
    if (tag) setTagSize(tag.offsetWidth, tag.offsetHeight);
  });
  return (
    <div ref={ref} className={style ? styles.placed : styles.tagBox} style={style} data-kind={kind}>
      {children}
    </div>
  );
}

function ChannelTag({ channel }: { channel: ActiveChannel }) {
  // The bar fills by CSS animation, started where the channel already is (it may have begun a
  // frame or two before this render). Use, now Stop, or a tap here stops it.
  const elapsed = Math.max(0, performance.now() - channel.startedAt);
  return (
    <button
      type="button"
      className={`ui-interactive ${styles.prompt} ${styles.channel}`}
      onClick={() => pressInteract()}
      aria-label={`${channel.label}. Stop`}
      data-testid="interact-progress"
    >
      <span className={styles.label}>{channel.label}</span>
      <span className={styles.bar} aria-hidden="true">
        <span
          key={channel.startedAt}
          className={styles.fill}
          style={{
            animationDuration: `${channel.durationMs}ms`,
            animationDelay: `-${Math.min(elapsed, channel.durationMs)}ms`,
          }}
        />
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
