import { GuideStepType, RecipeType, type GuideStepDef } from '@fch/content';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { gameContent } from '../../content';
import { gameStore, onGameEvents, useGameState } from '../../state/game-store';
import { useInteractionState } from '../../state/interaction-store';
import { CarvedEdge } from '../carved/CarvedEdge';
import { CarvedIcon } from '../icons/CarvedIcon';
import { useUnderCards } from '../screens/downed/fit-between';
import { useNamingShown } from '../screens/chihuahuas/naming-shown';
import { useWokeShown } from '../screens/downed/woke-shown';
import { useThreat } from '../touch/touch-context';
import { setGuideAsks } from './guide-asks';
import {
  guideTargetName,
  guideTargetWhere,
  setGuidePoint,
  subscribeGuideTarget,
} from './guide-point';
import { shownAfter, type Shown } from './guide-model';
import {
  NO_PROGRESS,
  currentStep,
  LIGHT_HINT_S,
  LIT_AFTER_IDLE_S,
  NO_LIGHT_HINT,
  nextLightHint,
  type LightHint,
  litStep,
  litPromptKind,
  offStepUse,
  stepText,
  isAgain,
  whereWords,
  withTarget,
  withEvents,
  withPhase,
  trackWalk,
  walkTarget,
  withWalk,
  fireStates,
  lineShows,
  withFire,
  withPack,
  withRecipeCounts,
  withState,
  ownPackOut,
  type GuideProgress,
} from './guide-model';
import { hugWidth, lineCount, overhang } from './hug-words';
import styles from './GuideLine.module.css';

/** How long a finished step stays, ticked, before the next one shows, ms (unless it says). */

let ordered: GuideStepDef[] | null = null;
function guideSteps(): readonly GuideStepDef[] {
  ordered ??= withRecipeCounts(
    [...gameContent().all(GuideStepType)].sort((a, b) => a.order - b.order),
    (recipe, item) =>
      gameContent()
        .get(RecipeType, recipe as never)
        ?.inputs.find((i) => i.item === item)?.count ?? 0,
  );
  return ordered;
}

/**
 * The first minutes' guide (#296, the owner's playable build): one short line at a time, at the
 * top under the bar, saying what to do next and how. Each goes once the sim says it is done. It
 * steps aside while anyone is down (their rows take that place) and while the card after waking
 * at camp shows (#393: one card in that place) and in a fight, and is hidden (still counting:
 * crafting and equipping happen in the pack) while a menu or the pack is open. Presentation only.
 */
export function GuideLine({ hidden = false }: { hidden?: boolean }) {
  const [progress, setProgress] = useState<GuideProgress>(NO_PROGRESS);
  // What the pack and the hand hold (#397: the stick, taking it up, the fiber).
  const slots = useGameState((s) => s.inventory?.slots ?? null);
  const held = useGameState((s) => s.equipment?.MAIN_HAND?.itemId ?? null);
  const holding = held !== null;
  useEffect(() => {
    setProgress((p) => withPack(p, slots, holding, held));
  }, [slots, holding, held]);
  const localEntityId = useGameState((s) => s.localEntityId);
  const clock = useGameState((s) => s.phaseClock);
  const anyoneDown = useGameState((s) => Object.values(s.entities).some((e) => e.player?.downed));
  const woke = useWokeShown();
  // The recruit's name card has the top while it is up (item 9 of the #397 follow-up).
  const naming = useNamingShown();
  // In a fight no hint but the fire's warnings (#393): the rest come back when it is over.
  const fight = useThreat();

  useEffect(
    () => onGameEvents((events) => setProgress((p) => withEvents(p, events, localEntityId))),
    [localEntityId],
  );
  useEffect(() => {
    const at = (s: ReturnType<typeof gameStore.getState>) =>
      s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
    // Not a state set per snapshot: only when the walk the guide counts changes (#393, React #185).
    const track = trackWalk(walkTarget(guideSteps()), (walk) =>
      setProgress((p) => withWalk(p, walk)),
    );
    const first = at(gameStore.getState());
    if (first) track(first);
    return gameStore.subscribe((s) => {
      const t = at(s);
      if (t) track(t);
    });
  }, []);
  useEffect(() => {
    if (clock) setProgress((p) => withPhase(p, clock.phase, clock.day));
  }, [clock]);
  // Their own pack out where they fell (#397): the line is about it until it is taken back.
  const packOut = useGameState((s) => ownPackOut(s.packs, s.localPlayerId));
  useEffect(() => {
    setProgress((p) => withState(p, 'OWN_PACK_OUT', packOut));
  }, [packOut]);
  // The fire out (#393): it no longer keeps them off (nor heals, where it heals); the guide says so,
  // and how to relight: wood alone while its embers glow (#394), a torch once they are cold.
  const fire = useInteractionState((s) => s.campfire);
  // The fire low (#393): it burns down between the authority's messages, so the moment it is
  // low is timed from the last one, as the embers' cooling is.
  useEffect(() => {
    const f = fireStates(fire);
    setProgress((p) => withFire(p, f));
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (f.embersMs > 0)
      timers.push(
        setTimeout(() => setProgress((p) => withState(p, 'FIRE_EMBERS', false)), f.embersMs),
      );
    if (f.lowInMs > 0)
      timers.push(setTimeout(() => setProgress((p) => withState(p, 'FIRE_LOW', true)), f.lowInMs));
    return () => timers.forEach(clearTimeout);
  }, [fire]);

  // While Use names something, the hint for it rather than how to walk, once they have walked a
  // little, used it, or stood still a while with Search or Gather lit (#397, the supervisor).
  // A thing that needs a tool the player lacks is not lit (#397, playing 13: "Chop the fallen
  // hardwood first: press Chop" beside a hardwood with no hatchet): Use cannot do it.
  const litKind = useInteractionState((s) => litPromptKind(s.prompt));
  // What Use names, for the line when it names something the step does not (must 5).
  const litVerb = useInteractionState((s) => (litPromptKind(s.prompt) ? s.prompt!.verb : null));
  const litName = useInteractionState((s) => (litPromptKind(s.prompt) ? s.prompt!.name : null));
  const lit = useMemo(
    () => (litKind && litVerb && litName ? { kind: litKind, verb: litVerb, name: litName } : null),
    [litKind, litVerb, litName],
  );
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    setIdle(false);
    const timer = setTimeout(() => setIdle(true), LIT_AFTER_IDLE_S * 1000);
    return () => clearTimeout(timer);
  }, [progress.walked]);
  // It gets dark with the light off: said once (#397, the flashlight starts off by day).
  const lightOn = useGameState((s) =>
    s.localEntityId === null ? false : s.entities[s.localEntityId]?.player?.light?.on === true,
  );
  const [lightHint, setLightHint] = useState<LightHint>(NO_LIGHT_HINT);
  useEffect(() => {
    setLightHint((h) => nextLightHint(h, progress.phase, lightOn));
  }, [progress.phase, lightOn]);
  useEffect(() => {
    setProgress((p) => withState(p, 'LIGHT_OFF_IN_DARK', lightHint.holds));
    if (!lightHint.holds) return undefined;
    const timer = setTimeout(
      () => setLightHint((h) => nextLightHint(h, progress.phase, lightOn, true)),
      LIGHT_HINT_S * 1000,
    );
    return () => clearTimeout(timer);
  }, [lightHint.holds]);
  const step = useMemo(
    () => litStep(guideSteps(), progress, currentStep(guideSteps(), progress), litKind, idle),
    [progress, litKind, idle],
  );
  const shown = useShownStep(step);
  // In a fight only the fire's warnings (`urgent`); the marker points while the line shows and its
  // step is not yet done (#393).
  const showing = shown
    ? lineShows(shown.step, { down: anyoneDown, woke, hidden, fight, naming })
    : false;
  const pointing = shown && showing && !shown.done ? (shown.step.point ?? null) : null;
  // Before paint: the target's name is in the first frame of the step's words.
  useLayoutEffect(() => {
    setGuidePoint(pointing);
    return () => setGuidePoint(null);
  }, [pointing]);
  // The control the step asks for is the one gold thing while the step shows (#397 rule 5).
  const asking = shown && showing && !shown.done ? (shown.step.asks ?? null) : null;
  useLayoutEffect(() => {
    setGuideAsks(asking);
    return () => setGuideAsks(null);
  }, [asking]);
  if (!shown || !showing) return null;
  return (
    <GuideCard
      step={shown.step}
      done={shown.done}
      lit={lit}
      again={isAgain(guideSteps(), shown.step, progress)}
    />
  );
}

/** The step on screen (`shownAfter`): a finished one stays, ticked, before the next; a fire warning at once. */
function useShownStep(step: GuideStepDef | null): Shown {
  const [shown, setShown] = useState<Shown>(step ? { step, done: false } : null);
  useEffect(() => {
    const next = shownAfter(shown, step);
    if (next.now !== shown) {
      setShown(next.now);
      return;
    }
    const then = next.then;
    if (!then) return undefined;
    const timer = setTimeout(() => setShown(then.shown), then.ms);
    return () => clearTimeout(timer);
  }, [step, shown]);
  return shown;
}

/**
 * The words with each "Inventory" drawn as the backpack its button shows (#397, the supervisor:
 * the button has no word, so the line shows what to look for). Read aloud as "Inventory".
 */
export function withButtonIcons(words: string): ReactNode {
  const parts = words.split(/\bInventory\b/);
  if (parts.length === 1) return words;
  return parts.flatMap((part, i) =>
    i === 0
      ? [part]
      : [
          <span key={i} className={styles.icon} role="img" aria-label="Inventory">
            <CarvedIcon name="pack" size={17} fitWidth />
          </span>,
          part,
        ],
  );
}

export function GuideCard({
  step,
  done,
  lit = null,
  again = false,
}: {
  step: GuideStepDef;
  done: boolean;
  /** What Use names now: a thing of another kind than the step's, the line names its button. */
  lit?: { readonly kind: string; readonly verb: string; readonly name: string } | null;
  /** The step is back after a later one was done: its `again` line. */
  again?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useUnderCards(ref);
  // The words name what the marker points at (#393), kept as long as the marker keeps it.
  const nameNow = useCallback(() => guideTargetName(step.point), [step.point]);
  const target = useSyncExternalStore(subscribeGuideTarget, nameNow, nameNow);
  // Out of the picture a while: which way it lies (#397 follow-up 1).
  const whereNow = useCallback(() => guideTargetWhere(step.point), [step.point]);
  const where = useSyncExternalStore(subscribeGuideTarget, whereNow, whereNow);
  // Until Use names the step's thing, what to do from here (#397 rule 6); a finished step keeps
  // the words it was ticked with.
  const words =
    offStepUse(step, done, lit) ??
    withTarget(
      stepText(step, again, done ? undefined : (lit?.kind ?? null)),
      target,
      whereWords(step, done, lit, where),
    );
  useHugWords(ref, `${step.id}:${done ? 1 : 0}:${words}`);
  return (
    <div
      ref={ref}
      key={step.id}
      className={`hud-legible carved ${styles.guide}`}
      role="status"
      aria-live="polite"
      data-testid="guide-line"
      data-step={step.id}
      data-done={done ? 'true' : 'false'}
      data-keep-clear
    >
      <span className={styles.mark} aria-hidden="true">
        {done ? '✓' : '›'}
      </span>
      <span className={styles.text}>{withButtonIcons(words)}</span>
      <CarvedEdge seed={7} />
    </div>
  );
}

/**
 * A card ends at its widest line (#393 review: two-line cards left their right third empty), both
 * ways up (#397 blind review: one rule for the guide card). Its left edge and top stay where they
 * are, so the words do not move from one step to the next; only the card's right edge follows them.
 */
function useHugWords(ref: RefObject<HTMLDivElement | null>, words: string): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const text = el.querySelector<HTMLElement>(`.${styles.text}`);
    if (!text) return;
    /** The words' line boxes now (a new range each time: new words replace its nodes). */
    const rects = () => {
      const range = document.createRange();
      range.selectNodeContents(text);
      return Array.from(range.getClientRects());
    };
    const pad = () => Number.parseFloat(getComputedStyle(el).paddingRight) || 0;
    /** Whether a line of the words ends past the card's inner edge (by more than half a pixel). */
    const out = () => overhang(el.getBoundingClientRect(), pad(), rects()) > 0.5;
    /** Narrows the card to its widest line, from its width now; nothing while it is not laid out. */
    const narrow = () => {
      const box = el.getBoundingClientRect();
      const width = hugWidth({ width: box.width, right: box.right }, pad(), rects());
      if (width === null) return;
      // Only while its words keep their lines and stay inside it: narrower, balanced text re-wraps
      // shorter, and narrowing after it again folded the card to a word a line (#397 rule 6,
      // caught on the join before it went out); and a line that did not re-wrap hung past the
      // card's edge (#397 follow-up, on an iPhone).
      const before = lineCount(rects());
      const was = el.style.width;
      el.style.width = `${width}px`;
      if (lineCount(rects()) > before || out()) el.style.width = was;
    };
    /** From its full width again: new words, or a new screen size. */
    const fit = () => {
      el.style.width = '';
      narrow();
    };
    /**
     * After any change of size, the card's or its words': words past its edge (set for other
     * words, or laid out late) fit it afresh; otherwise it only narrows. Runs after layout and
     * before paint, so no picture shows the words outside the card.
     */
    const check = () => (out() ? fit() : narrow());
    fit();
    // Laid out later (shown, its font come): checked then. Narrowing never widens it and a fit
    // from full width leaves nothing outside, so this settles at once.
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
    seen?.observe(el);
    seen?.observe(text);
    addEventListener('resize', fit);
    return () => {
      seen?.disconnect();
      removeEventListener('resize', fit);
    };
  }, [ref, words]);
}
