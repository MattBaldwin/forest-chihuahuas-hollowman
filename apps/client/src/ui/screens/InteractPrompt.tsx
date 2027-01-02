import { ItemType } from '@fch/content';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useSyncExternalStore } from 'react';
import { tagPath, type TagSpot } from '../../camera/tag-place';
import { useInputMode } from '../../input/touch/input-mode';
import { gameContent } from '../../content';
import {
  pressInteract,
  useInteractionState,
  type ActiveChannel,
  type Learnt,
  type Notice,
  type PromptTarget,
  sameRef,
} from '../../state/interaction-store';
import {
  playerBox,
  setTagSize,
  useFightQuiet,
  useNameOnUse,
  useTagSpot,
} from '../../state/tag-store';
import { CarvedEdge, CarvedShadow } from '../carved/CarvedEdge';
import { TAG_CHISEL } from '../carved/carved-edge';
import { safeInsets } from '../../camera/safe-insets';
import { LEARNT_KEEP_CLEAR, placeLearnt, type Box } from './learnt-place';
import { ItemIcon } from './inventory/icons';
import styles from './InteractPrompt.module.css';

/** The tag's carved edge (#296 round 6): half the panels' wander, one seed for every tag. */
const TAG_CUT = { seed: 20, chisel: TAG_CHISEL } as const;

/** How long a notice stays up, ms (matches the CSS fade). */
const NOTICE_MS = 2600;
/**
 * #296 round 6 review ("the tag jumps to the button and vanishes in one frame"): when the name
 * moves from the tag to Use, the tag slides toward Use over this long, ms, fading as the name
 * fades in there…
 */
export const TAG_SLIDE_MS = 150;
/** …and when the prompt ends, the tag, the name on Use and the ring fade out together, ms. */
export const TAG_FADE_MS = 120;

/** What the prompt showed last frame. */
export interface PromptFrame {
  prompt: PromptTarget | null;
  spot: TagSpot | null;
  channel: boolean;
  nameOnUse: boolean;
}

/** A copy of the last tag, drawn while it leaves (display only: no test ids, no taps). */
export interface TagGhost {
  prompt: PromptTarget;
  spot: TagSpot | null;
  mode: 'SLIDE' | 'FADE';
}

/** Whether the tag just left, and how: toward Use (`SLIDE`) or with the prompt (`FADE`). */
export function tagGhost(prev: PromptFrame, next: PromptFrame): TagGhost | null {
  if (!prev.prompt || prev.channel || next.channel) return null;
  const same = !!next.prompt && sameRef(next.prompt.target, prev.prompt.target);
  if (same && prev.spot && !next.spot && next.nameOnUse) {
    return { prompt: prev.prompt, spot: prev.spot, mode: 'SLIDE' };
  }
  if (!next.prompt) return { prompt: prev.prompt, spot: prev.spot, mode: 'FADE' };
  return null;
}

/** The leaving tag, kept for its animation, then dropped. */
function useTagGhost(frame: PromptFrame): { ghost: TagGhost; id: number } | null {
  const prev = useRef<PromptFrame>(frame);
  const [shown, setShown] = useState<{ ghost: TagGhost; id: number } | null>(null);
  useLayoutEffect(() => {
    const was = prev.current;
    prev.current = frame;
    const g = tagGhost(was, frame);
    if (!g) {
      // The same object back (or a new one): no copy over the live tag.
      if (frame.prompt) setShown(null);
      return;
    }
    const id = performance.now();
    setShown({ ghost: g, id });
    const t = setTimeout(
      () => setShown((s) => (s?.id === id ? null : s)),
      g.mode === 'SLIDE' ? TAG_SLIDE_MS : TAG_FADE_MS,
    );
    return () => clearTimeout(t);
  }, [frame.prompt, frame.spot, frame.channel, frame.nameOnUse]);
  return shown;
}

/** How far the tag's middle is from Use's, px (0, 0 without the button). */
function towardUse(spot: TagSpot): { dx: number; dy: number } {
  const use = document.querySelector('[data-testid="touch-interact"]');
  if (!use) return { dx: 0, dy: 0 };
  const r = use.getBoundingClientRect();
  return {
    dx: r.left + r.width / 2 - (spot.left + spot.width / 2),
    dy: r.top + r.height / 2 - (spot.top + spot.height / 2),
  };
}

/**
 * The interaction prompt (#34), since #296 round 3 a small name tag tied to the object: on a
 * touch screen the Use button carries the verb (GATHER, SEARCH, PICK UP), so the tag only names
 * what it acts on, 12 to 20 pt above it with a pointer (`camera/tag-place.ts`). With a keyboard it
 * also shows the key and the verb. It is a real button: a tap on it works as one on Use. Below it
 * runs the channel's progress, and above, a short notice of what came of it.
 */
export function InteractPrompt() {
  const prompt = useInteractionState((s) => s.prompt);
  const ahead = useInteractionState((s) => s.ahead);
  const channel = useInteractionState((s) => s.channel);
  const notice = useInteractionState((s) => s.notice);
  const learnt = useInteractionState((s) => s.learnt);
  const noticeShown = useFreshNotice(notice?.id ?? null);
  const learntShown = useFreshNotice(learnt?.id ?? null);
  const spot = useTagSpot();
  const nameOnUse = useNameOnUse();
  const touch = useInputMode() === 'TOUCH';
  const quiet = useFightQuiet();
  const upright = useUpright();
  const leaving = useTagGhost({
    prompt: quiet ? null : prompt,
    spot,
    channel: channel !== null,
    nameOnUse,
  });
  const ghost = leaving?.ghost;
  const move = ghost?.mode === 'SLIDE' && ghost.spot ? towardUse(ghost.spot) : { dx: 0, dy: 0 };
  return (
    <>
      <InteractPromptView
        prompt={prompt}
        ahead={ahead}
        channel={channel}
        notice={notice && noticeShown ? notice : null}
        learnt={learnt && learntShown ? learnt : null}
        spot={spot}
        touch={touch}
        quiet={quiet}
        upright={upright}
      />
      {ghost && (
        <div
          key={leaving.id}
          className={styles.ghost}
          data-mode={ghost.mode}
          aria-hidden="true"
          style={
            {
              '--ghost-dx': `${move.dx}px`,
              '--ghost-dy': `${move.dy}px`,
              '--ghost-ms': `${ghost.mode === 'SLIDE' ? TAG_SLIDE_MS : TAG_FADE_MS}ms`,
              // It shrinks about its own middle, not the screen's.
              transformOrigin: ghost.spot
                ? `${ghost.spot.left + ghost.spot.width / 2}px ${ghost.spot.top + ghost.spot.height / 2}px`
                : undefined,
            } as CSSProperties
          }
        >
          <InteractPromptView
            prompt={ghost.prompt}
            channel={null}
            notice={null}
            spot={ghost.spot}
            touch={touch}
            ghost
          />
        </div>
      )}
    </>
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
  /** Where the tag goes, from the target's drawn outline (null: its default spot). */
  spot?: TagSpot | null;
  /**
   * In a fight's quiet (the supervisor, 02:30Z): no tag anywhere, the default spot included (a
   * "Cooler" tag stood at the top over the vitals while Use was dark). The channel's strip stays.
   */
  quiet?: boolean;
  /**
   * A phone held upright: the name of something ahead is left out (the supervisor, 14 film): it
   * has a fixed place above the horizon, and upright that is the treetops, far from the thing.
   */
  upright?: boolean;
  /** On a touch screen (Use carries the verb; no key). */
  touch?: boolean;
  /** A leaving copy (`TagGhost`): not measured, no test ids, not tappable. */
  ghost?: boolean;
  /** Recipes just learnt, said near the top of the screen (null once faded). */
  learnt?: Learnt | null;
}

/** The prompt as a pure view of its state (tests render it directly). */
export function InteractPromptView({
  prompt,
  ahead = null,
  channel,
  notice,
  spot = null,
  touch = false,
  ghost = false,
  learnt = null,
  quiet = false,
  upright = false,
}: InteractPromptViewProps) {
  const noticeDef = itemDef(notice?.itemId);
  // Recipes just learnt (#362): a place of its own by the pack, never on the tag (round 11).
  const learntEl = learnt && !ghost && <LearntNote key={learnt.id} learnt={learnt} />;
  const tag = channel ? (
    <ChannelTag channel={channel} />
  ) : (
    prompt &&
    !quiet && (
      <button
        type="button"
        // On a phone the tag is a label, not a control (Use is): presses go through it (#296 round 7).
        className={touch ? styles.prompt : `ui-interactive ${styles.prompt}`}
        data-blocked={prompt.missingTool ? 'true' : 'false'}
        data-touch={touch ? 'true' : 'false'}
        onClick={ghost ? undefined : () => pressInteract()}
        aria-keyshortcuts="E"
        aria-label={`${prompt.verb} ${prompt.name}${prompt.detail ? `, ${prompt.detail}` : ''}`}
        data-testid={ghost ? undefined : 'interact-prompt'}
        tabIndex={ghost ? -1 : undefined}
      >
        {!touch && <kbd className={styles.key}>E</kbd>}
        <span className={styles.label}>
          {!touch && <span className={styles.verb}>{prompt.verb} </span>}
          <PromptName name={prompt.name} />
          {prompt.detail && <Detail detail={prompt.detail} />}
        </span>
        {prompt.missingTool && <span className={styles.need}>Needs a tool</span>}
      </button>
    )
  );
  const noticeEl = notice && (
    <div
      key={notice.id}
      ref={keepOnScreen}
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
  );
  // Placed on its object: the tag and its pointer drawn as one shape behind it.
  if (spot && tag) {
    return (
      <>
        {learntEl}
        <PlacedTag spot={spot} ghost={ghost} blocked={Boolean(prompt?.missingTool)}>
          {noticeEl}
          {tag}
        </PlacedTag>
      </>
    );
  }
  // No tag on the object: with touch, Use says it all (and names it, #296 round 4); with a
  // keyboard, the usual spot. On touch the tag is still laid out, unseen, so the scene always
  // places it at its real size (an unmeasured tag guessed wide and found no room).
  return (
    <>
      {learntEl}
      <div className={styles.anchor}>
        {noticeEl}
        {!touch && tag && (
          <MeasuredTag kind="DEFAULT" measure={!ghost}>
            {tag}
          </MeasuredTag>
        )}
        {touch && prompt && !channel && !ghost && (
          <div className={styles.unseen} aria-hidden="true">
            <MeasuredTag kind="UNSEEN">
              <button type="button" className={styles.prompt} data-touch="true" tabIndex={-1}>
                <span className={styles.label}>
                  <PromptName name={prompt.name} />
                  {prompt.detail && <Detail detail={prompt.detail} />}
                </span>
              </button>
            </MeasuredTag>
          </div>
        )}
        {ahead && !prompt && !channel && !quiet && !upright && (
          <span className={styles.ahead} data-testid="interact-ahead">
            {ahead}
          </span>
        )}
      </div>
    </>
  );
}

/**
 * A tag placed on its object, its card drawn round it as one shape. The scene places it at the
 * size it measured last; when the text changes (a short name to a long one), the card is drawn at
 * the new size in the same frame (#397: for one frame the long name stood 22 px outside the short
 * name's card). A size set in a layout effect renders again before the frame is painted, so the
 * card and the text change together; the scene moves it, at its new size, on its next frame.
 */
function PlacedTag({
  spot,
  ghost,
  blocked,
  children,
}: {
  spot: TagSpot;
  ghost: boolean;
  blocked: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector('[data-kind] button');
    if (!(el instanceof HTMLElement)) return;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const same = (a: number, b: number) => Math.abs(a - b) < 0.5;
    const next = same(width, spot.width) && same(height, spot.height) ? null : { width, height };
    setSize((was) =>
      was === next || (was && next && same(was.width, next.width) && same(was.height, next.height))
        ? was
        : next,
    );
  });
  const drawn = size ? { ...spot, ...size } : spot;
  return (
    <div ref={ref} className={styles.placedTag}>
      <svg
        className={styles.shape}
        aria-hidden="true"
        data-testid={ghost ? undefined : 'interact-tag-shape'}
      >
        <CarvedShadow d={tagPath(drawn, 6, TAG_CUT)} blur={3} />
        <path
          d={tagPath(drawn, 6, TAG_CUT)}
          data-pointer={drawn.pointer}
          data-kind={drawn.kind}
          data-blocked={blocked ? 'true' : 'false'}
        />
      </svg>
      <MeasuredTag style={{ left: spot.left, top: spot.top }} kind={spot.kind} measure={!ghost}>
        {children}
      </MeasuredTag>
    </div>
  );
}

/** The tag's box: measured, so the scene places it at its real size. */
function MeasuredTag({
  children,
  style,
  kind,
  measure = true,
}: {
  children: ReactNode;
  style?: CSSProperties;
  kind: string;
  measure?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!measure) return;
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
      data-item={channel.itemId}
    >
      {channel.itemId ? (
        // A craft (#362): the item it makes beside its label.
        <span className={styles.channelRow}>
          <span className={styles.channelItem} data-testid="channel-item">
            <ItemIcon def={itemDef(channel.itemId)} size={24} />
          </span>
          <span className={styles.label}>{channel.label}</span>
        </span>
      ) : (
        <span className={styles.label}>{channel.label}</span>
      )}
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

/** What the learnt-recipes note keeps off: every drawn control, card and mark, and the player. */
function learntKeepClear(self: HTMLElement): Box[] {
  const out: Box[] = [];
  const els = document.querySelectorAll<HTMLElement | SVGElement>(LEARNT_KEEP_CLEAR);
  for (const el of els) {
    if (el === self || self.contains(el)) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (
      el.dataset.touchButton !== undefined &&
      el.dataset.visible !== 'true' &&
      Number(style.opacity) <= 0
    )
      continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  const p = playerBox();
  if (p) out.push(p);
  return out;
}

/**
 * "New recipes / In Crafting" (#362), placed each frame by `placeLearnt` (#296 round 11): beside
 * the pack it names, clear of every control, card, the tag, the crosshair and the player. Hand-cut
 * like the cards round it. Hidden for the odd frame with nowhere clear.
 */
function LearntNote({ learnt }: { learnt: Learnt }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let held: { left: number; top: number } | null = null;
    let raf = 0;
    const place = () => {
      const el = ref.current;
      if (el) {
        const pack = document
          .querySelector('[data-testid="open-inventory"]')
          ?.getBoundingClientRect();
        held = placeLearnt(
          { width: el.offsetWidth, height: el.offsetHeight },
          { width: window.innerWidth, height: window.innerHeight, safe: safeInsets() },
          pack && pack.width > 0
            ? { left: pack.left, top: pack.top, right: pack.right, bottom: pack.bottom }
            : null,
          learntKeepClear(el),
          held,
        );
        if (held) {
          el.style.left = `${held.left}px`;
          el.style.top = `${held.top}px`;
          el.style.visibility = 'visible';
        } else el.style.visibility = 'hidden';
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div
      ref={ref}
      className={`carved ${styles.learnt}`}
      role="status"
      data-testid="recipes-learnt"
      style={{ visibility: 'hidden' }}
    >
      {/* Hand-cut like the tag and the cards round it (#296 round 11), its edge in amber. */}
      <CarvedEdge seed={31} chisel={TAG_CHISEL} />
      <span className={styles.learntTitle}>{learnt.count > 1 ? 'New recipes' : 'New recipe'}</span>
      <span className={styles.learntWhere}>In Crafting</span>
    </div>
  );
}

/**
 * A notice is placed at its tag's left edge; a long one ("Found 4 Fiber, 2 Marshmallow, 5
 * Scrap…", the playable build's first crate) ran off the screen's right edge and under Pick up.
 * Once laid out, it is moved back inside the screen, 8 px from either edge.
 */
export function keepOnScreen(el: HTMLElement | null): void {
  if (!el) return;
  el.style.removeProperty('translate');
  const r = el.getBoundingClientRect();
  const width = el.ownerDocument.defaultView?.innerWidth ?? r.right;
  const over = r.right - (width - NOTICE_EDGE);
  const under = NOTICE_EDGE - r.left;
  const dx = over > 0 ? -Math.min(over, r.left - NOTICE_EDGE) : under > 0 ? under : 0;
  // Nor over a HUD card or a top button (`data-keep-clear`; the supervisor, 02:30Z: with the
  // camera pitched down "+2 Stick · +2 Wood" lay over the pack and MENU buttons): moved down
  // below every one it would cover, where it was placed across.
  const boxes = Array.from(
    el.ownerDocument.querySelectorAll?.<HTMLElement>('[data-keep-clear]') ?? [],
    (k) => (k.contains(el) ? null : k.getBoundingClientRect()),
  ).filter((b): b is DOMRect => b !== null && b.width > 0 && b.height > 0);
  const dy = noticeDrop(
    { left: r.left + dx, right: r.right + dx, top: r.top, bottom: r.bottom },
    boxes,
  );
  if (dx !== 0 || dy !== 0)
    el.style.translate = `${dx.toFixed(1)}px ${dy === 0 ? '0' : `${dy.toFixed(1)}px`}`;
}

/**
 * How far down (px) a notice at `r` moves to lie under none of `boxes`: below the lowest one it
 * meets, again until it meets none (each move can bring it onto the next card down).
 */
export function noticeDrop(
  r: { left: number; right: number; top: number; bottom: number },
  boxes: readonly { left: number; right: number; top: number; bottom: number }[],
): number {
  let dy = 0;
  for (let pass = 0; pass < 8; pass++) {
    const top = r.top + dy;
    const bottom = r.bottom + dy;
    const hit = boxes.filter(
      (b) => r.left < b.right && r.right > b.left && top < b.bottom && bottom > b.top,
    );
    if (hit.length === 0) break;
    dy = Math.max(...hit.map((b) => b.bottom)) + NOTICE_EDGE / 2 - r.top;
  }
  return dy;
}

/** Room kept between a notice and the screen's edge, px. */
export const NOTICE_EDGE = 8;

/** A name's last word and its count ("Marshmallow\u00a0×2"), kept whole on a line. */
const COUNTED = /^(.*?)(\S+\u00a0×\d+)$/u;

/**
 * A prompt's name. A count stays with the word before it, and that pair is never broken: a phone
 * tag once read "Marshmallow ×" over "2" (#397, the supervisor), the narrow box breaking a word
 * anywhere. The tag widens to the pair instead.
 */
export function PromptName({ name }: { name: string }) {
  const m = COUNTED.exec(name);
  if (!m) return <>{name}</>;
  return (
    <>
      {m[1]}
      <span className={styles.whole}>{m[2]}</span>
    </>
  );
}

/**
 * The state after a name (#393: "Camp fire · 13 min left"): after a dot on one line, or on a
 * phone, where the tag wraps, on a line of its own, whole (it once broke as "13 min / left").
 */
function Detail({ detail }: { detail: string }) {
  return (
    <span className={styles.detail}>
      <span className={styles.detailDot}> · </span>
      {detail}
    </span>
  );
}

const portraitQuery = () =>
  typeof matchMedia === 'function' ? matchMedia('(orientation: portrait)') : null;

function subscribePortrait(onChange: () => void): () => void {
  const query = portraitQuery();
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

/** Whether the screen is taller than wide (false where it cannot be told). */
function useUpright(): boolean {
  return useSyncExternalStore(
    subscribePortrait,
    () => portraitQuery()?.matches ?? false,
    () => false,
  );
}
