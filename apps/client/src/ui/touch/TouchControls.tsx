import { fitUseName, USE_NAME_PAD, widestLine } from './use-name-fit';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useComms } from '../../comms/comms-store';
import { installTouchGuards } from '../../input/touch/browser-guards';
import { useInputMode, watchInputMode, type InputMode } from '../../input/touch/input-mode';
import { touchSink } from '../../input/touch/touch-bridge';
import { TouchController, type TouchButtonSpec } from '../../input/touch/touch-controller';
import {
  buttonVisible,
  clampStick,
  GatherBeside,
  interactQuiet,
  MOVED_ON_GATHER_BESIDE,
  inStickZone,
  orientationOf,
  movedOnSwap,
  placeButtons,
  SlotSwap,
  attackHasCorner,
  STICK_DRAG_SLOP,
  STICK_SIDE_COMMIT_MS,
  handIcon,
  stickHome,
  nameBesideUseWidth,
  placeUseName,
  useNameTail,
  TOUCH_BUTTONS,
  TOUCH_LAYOUTS,
  useIcon,
  wantsGatherBeside,
  type OrientationLayout,
  type PlacedButton,
  type TouchButtonId,
  type Viewport,
} from '../../input/touch/touch-layout';
import { useTouchSettings } from '../../input/touch/touch-settings';
import { interactionStore, useInteractionState } from '../../state/interaction-store';
import { lightShown, onLightShown } from '../../state/light-shown';
import {
  circleOnBox,
  namedRingBox,
  playerBox,
  useNameOnUse,
  useUseWhere,
} from '../../state/tag-store';
import { OFF_VIEW_WORDS, type OffView } from '../../camera/off-view-words';
import { TAG_FADE_MS } from '../screens/InteractPrompt';
import styles from './TouchControls.module.css';
import { useAttackWaiting } from '../../state/attack-cue';
import { useCrouchHeld } from '../../state/crouch-cue';
import { guideLight, useGuideAsks } from '../guide/guide-asks';
import {
  CANT,
  selectFoeInAim,
  selectUnaffordable,
  useFightHeld,
  useTouchContext,
} from './touch-context';
import { TiredWord, TIRED_WORD_MS } from './tired-word';
import { UseProgress } from './UseProgress';
import { useGameState } from '../../state/game-store';
import { CORNER_GLYPH, smallGlyphSize, TouchGlyph } from './touch-icons';
import { carvedDiscMask, DISC_CHISEL } from '../carved/carved-edge';
import { drawTouch } from './dom-writes';
import { FadePlaces } from '../../input/touch/fade-place';
import { matesOnScreen } from '../../state/mates-on-screen';
import { onABody, reviveBodies } from '../../state/revive-bodies';

/**
 * Touch controls (#219, ADR 0050): the floating stick, drag-to-look and the context buttons.
 * Shown only while the player is using a finger (`useInputMode`), so desktop is unchanged and a
 * mouse that appears hides them at once. Everything goes through `TouchController` into the
 * game's `PlayerInput`, as the same intents the keyboard and mouse send.
 */
export function TouchControls() {
  useEffect(() => watchInputMode(), []);
  const mode = useInputMode();
  const chatOpen = useComms((s) => s.chatOpen);
  if (mode !== 'TOUCH') return null;
  return (
    <>
      <TouchCommsOffset />
      {touchControlsShown(mode, chatOpen) && <TouchOverlay />}
    </>
  );
}

/**
 * Moves the chat and ping dock clear of the touch buttons (`--touch-comms-bottom` and
 * `--touch-comms-right` on the HUD, which the HUD's other parts read). It stays while the chat is
 * open and the buttons are hidden (#238), so the chat opens where it was instead of hopping to the
 * corner.
 */
function TouchCommsOffset() {
  const probe = useRef<HTMLSpanElement>(null);
  const [orientation, setOrientation] = useState(() =>
    orientationOf(measure(null, null).width, measure(null, null).height),
  );
  useEffect(() => {
    const update = () => {
      const vp = measure(probe.current?.parentElement ?? null, null);
      setOrientation(orientationOf(vp.width, vp.height));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  const stickScale = useTouchSettings((s) => s.stickScale);
  const leftHanded = useTouchSettings((s) => s.leftHanded);
  useLayoutEffect(() => {
    const hud = probe.current?.parentElement;
    if (!hud) return;
    const layout = TOUCH_LAYOUTS[orientation];
    const { comms } = layout;
    hud.style.setProperty('--touch-comms-bottom', `${comms.bottom}px`);
    hud.style.setProperty('--touch-comms-right', `${comms.right}px`);
    hud.style.setProperty(
      '--touch-stick-reach',
      `${stickReach(layout, orientation === 'LANDSCAPE' && !leftHanded, stickScale)}px`,
    );
    return () => {
      hud.style.removeProperty('--touch-comms-bottom');
      hud.style.removeProperty('--touch-comms-right');
      hud.style.removeProperty('--touch-stick-reach');
    };
  }, [orientation, stickScale, leftHanded]);
  return <span ref={probe} hidden />;
}

/** Kept clear right of the idle stick's ring, px. */
const STICK_CLEAR = 12;

/**
 * How far in from the safe area's left edge the idle stick's ring reaches, with a margin (#296):
 * the chat's idle lines stop short of it, so they never hide the stick. 0 when the dock cannot
 * reach the stick: upright (the dock sits above the arc) or left-handed (the stick is on the
 * right, the dock already clear of that side's controls).
 */
/**
 * Whether Use is lit (amber, and gold when the guide asks for it): while it stops a channel, or names
 * something it can act on now. A thing that needs a tool the player is not holding is named, plain
 * (playable 13: Chop lit gold beside "Needs a tool").
 */
export function litForUse(channeling: boolean, verb: string | null, missingTool: boolean): boolean {
  return channeling || (verb !== null && !missingTool);
}

export function stickReach(layout: OrientationLayout, stickOnLeft: boolean, scale: number): number {
  if (!stickOnLeft) return 0;
  return Math.ceil(layout.stickHome.left + layout.stickRadius * scale + STICK_CLEAR);
}

/**
 * Whether the stick and buttons show (#238): on a touch screen, except while the chat input is
 * open. Typing needs the keyboard, which covers them, and they would be drawn over the HUD in the
 * space left above it. Hiding unmounts the overlay, whose controller lifts every finger
 * (`dispose`), so a stick or button held when chat opens is released, not stuck.
 */
export function touchControlsShown(mode: InputMode, chatOpen: boolean): boolean {
  return mode === 'TOUCH' && !chatOpen;
}

/** What each placed button does with a finger (a stick-side one yields a drag to the stick). */
export function buttonSpecs(placed: readonly PlacedButton[]): Map<string, TouchButtonSpec> {
  return new Map(
    placed.map(({ def, stickSide }) => [
      def.id,
      {
        behavior: def.behavior,
        look: def.look,
        ...(stickSide
          ? { stickSide: { slop: STICK_DRAG_SLOP, commitMs: STICK_SIDE_COMMIT_MS } }
          : {}),
      },
    ]),
  );
}

const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

const NO_SAFE = { top: 0, right: 0, bottom: 0, left: 0 };

function measure(root: HTMLElement | null, probe: HTMLElement | null): Viewport {
  const rect = root?.getBoundingClientRect();
  const width = rect?.width || (typeof innerWidth === 'number' ? innerWidth : 390);
  const height = rect?.height || (typeof innerHeight === 'number' ? innerHeight : 844);
  if (!probe || typeof getComputedStyle !== 'function') return { width, height, safe: NO_SAFE };
  const cs = getComputedStyle(probe);
  const px = (v: string) => Number.parseFloat(v) || 0;
  return {
    width,
    height,
    safe: {
      top: px(cs.paddingTop),
      right: px(cs.paddingRight),
      bottom: px(cs.paddingBottom),
      left: px(cs.paddingLeft),
    },
  };
}

const discMasks = new Map<string, string>();
/** A button's rim cut, by its size and a seed, made once. */
function discMask(size: number, seed: number): string {
  const key = `${size}:${seed}`;
  let m = discMasks.get(key);
  if (!m) {
    m = carvedDiscMask(size, { seed: 20 + seed, chisel: DISC_CHISEL });
    discMasks.set(key, m);
  }
  return m;
}

/** Which `CANT` bit dims each stamina-paid button. */
const CANT_BY_BUTTON: Partial<Record<TouchButtonId, number>> = {
  attack: CANT.ATTACK,
  dodge: CANT.DODGE,
  block: CANT.BLOCK,
};

/** The overlay itself, whatever the input mode (tests render it directly). */
export function TouchOverlay() {
  const rootRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef(new Map<string, HTMLElement>());
  const settings = useTouchSettings((s) => s);
  const ctx = useTouchContext();
  const attackWaiting = useAttackWaiting();
  const crouchHeld = useCrouchHeld();
  const channeling = useInteractionState((s) => s.channel !== null);
  const channel = useInteractionState((s) => s.channel);
  // #296 round 7: one rule for dimming. What the player can't pay for is dimmed; nothing else.
  const cant = useGameState(selectUnaffordable);
  // Full daylight: a lit button calmer (#397 blind review: LIGHT was the brightest thing by day).
  const day = useGameState((s) => s.phase === 'DAY');
  const tired = useRef(new TiredWord());
  useEffect(() => tired.current.afford(cant), [cant]);
  // #397 rule 3: a prompt held back for the fight is not on Use at all (no GATHER, lit or grey).
  const fightHeld = useFightHeld(ctx.threat);
  const asks = useGuideAsks();
  const promptVerb = useInteractionState((s) => s.prompt?.verb ?? null);
  const promptKind = useInteractionState((s) => s.prompt?.target.kind ?? null);
  // A thing that needs a tool the player lacks: Use names it, never gold (#397, playing 13).
  const promptBlocked = useInteractionState((s) => Boolean(s.prompt?.missingTool));
  const promptForm = useInteractionState((s) => s.prompt?.nodeForm);
  const promptTool = useInteractionState((s) => s.prompt?.nodeTool);
  const promptName = useInteractionState((s) => (fightHeld ? null : (s.prompt?.name ?? null)));
  // A teammate to revive: their name on one line, clear of their marker's stem (#397 point B).
  const reviving = useInteractionState((s) => s.prompt?.target.kind === 'DOWNED_PLAYER');
  // REVIVE armed or held (#397 (d), the supervisor): LIGHT and JUMP fade so the body under the
  // button column stays readable; REVIVE itself stays whole.
  const reviveArmed = useInteractionState(
    (s) => s.prompt?.target.kind === 'DOWNED_PLAYER' || s.channel?.target.kind === 'DOWNED_PLAYER',
  );
  // Something in the main hand (#397: with nothing, Attack shows a fist).
  const mainHand = useGameState((s) => Boolean(s.equipment?.MAIN_HAND));
  // No tag close to the object (#296 round 4): its name goes with Use instead.
  const nameOnUse = useNameOnUse();
  // #296 round 6: when the prompt ends, the name stays a moment, fading with the tag and ring.
  // Out of the picture, which way it lies (#397 must 8: no "Camp fire" with no fire in view).
  const where = useUseWhere();
  // A teammate to revive is named on the button itself (#397 rule 2): never beside it, where room
  // ran out upright and the name went.
  const useNameNow = useNameText(promptName, nameOnUse && !channeling && !reviving, where);
  const leavingName = useLeavingName(useNameNow, promptName === null);
  const [vp, setVp] = useState<Viewport>(() => measure(null, null));
  const orientation = orientationOf(vp.width, vp.height);
  const layout = TOUCH_LAYOUTS[orientation];
  const mirror = settings.leftHanded;
  // Use and Attack share the corner (#296 round 3): see `SlotSwap`.
  const swap = useRef<SlotSwap | null>(null);
  swap.current ??= new SlotSwap(attackHasCorner(ctx));
  const [swapped, setSwapped] = useState(swap.current.swapped);
  // Attack keeps the corner unless there is something to use (#296 round 10).
  // #397 G (the supervisor): ATTACK's gold is "a blow would land" (the melee assist's own
  // choice), not whether the diamond could be drawn.
  const blowLands = useGameState(selectFoeInAim);
  const armedRef = useRef(attackHasCorner(ctx));
  armedRef.current = attackHasCorner(ctx);
  // Armed with no threat near, Use stands next to Attack (#296 round 7): see `GatherBeside`.
  const besideRef = useRef<GatherBeside | null>(null);
  besideRef.current ??= new GatherBeside(wantsGatherBeside(ctx));
  const [beside, setBeside] = useState(besideRef.current.on);
  const wantBesideRef = useRef(wantsGatherBeside(ctx));
  wantBesideRef.current = wantsGatherBeside(ctx);
  const stickScale = settings.stickScale;
  // A button just hidden fades where it stood, then may move (#397: BLOCK hopped above JUMP as
  // the last enemy died). One more draw when the last fade ends, so it then takes its new place.
  const fadePlaces = useRef(new FadePlaces());
  // REVIVE lit (#397 (d); #397 and playable 13, the reviewer): every control lying on the
  // revivable body gives way (35 %, still usable), CROUCH and the resting stick ring too, so the
  // body stays readable; REVIVE itself stays whole. Where the body is not known on screen, LIGHT
  // and JUMP, which stand over it in the column. Read each frame, written to the DOM directly.
  const reviveArmedRef = useRef(reviveArmed);
  reviveArmedRef.current = reviveArmed;
  useEffect(() => {
    let raf = 0;
    const mark = (el: HTMLElement, on: boolean) => {
      if (on) {
        if (el.dataset.yield !== 'true') el.dataset.yield = 'true';
      } else if (el.dataset.yield !== undefined) delete el.dataset.yield;
    };
    const tick = () => {
      const armed = reviveArmedRef.current;
      const bodies = armed ? reviveBodies() : [];
      // #397 blind review of 6b8eaa8b, point 2: the pink ring round the body too (BLOCK lay on it
      // at full strength in 25 upright), and REVIVE itself, while on the body, only rim, hand and
      // word: no solid disc over the teammate.
      const ring = armed && bodies.length > 0 ? namedRingBox() : null;
      const under = ring ? [...bodies, ring] : bodies;
      for (const [id, el] of buttonRefs.current) {
        const box = el.getBoundingClientRect();
        const yields =
          armed &&
          id !== 'interact' &&
          (bodies.length > 0 ? onABody(box, under) : yieldsToRevive(id, true));
        mark(el, yields);
        // Point 46: on a teammate standing there, half strength while nobody touches it.
        const overMate = onABody(box, matesOnScreen());
        if (overMate) {
          if (el.dataset.overMate !== 'true') el.dataset.overMate = 'true';
        } else if (el.dataset.overMate !== undefined) delete el.dataset.overMate;
        const hollow = armed && id === 'interact' && onABody(box, bodies);
        if (hollow) {
          if (el.dataset.hollow !== 'true') el.dataset.hollow = 'true';
        } else if (el.dataset.hollow !== undefined) delete el.dataset.hollow;
      }
      const base = baseRef.current;
      if (base) {
        const b = base.getBoundingClientRect();
        const ring = namedRingBox();
        // At rest on a revivable body, or on the ring round the thing Use names (#397 review F).
        const onRing =
          ring !== null &&
          circleOnBox(
            { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2, r: b.width / 2 },
            ring,
          );
        mark(base, (armed && onABody(b, bodies)) || onRing);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  const [, setFadeDone] = useState(0);
  useEffect(() => {
    const end = fadePlaces.current.fadeEnds(now());
    if (end === null) return;
    const t = window.setTimeout(() => setFadeDone((n) => n + 1), end - now() + 1);
    return () => window.clearTimeout(t);
  });
  const placed = useMemo(
    () => placeButtons(layout, vp, mirror, { swapped, stickScale, gatherBeside: beside }),
    [layout, vp, mirror, swapped, stickScale, beside],
  );
  const moved = useMemo(() => movedOnSwap(layout, vp, mirror), [layout, vp, mirror]);
  const movedRef = useRef(moved);
  movedRef.current = moved;
  const specs = useRef(buttonSpecs(placed));
  specs.current = buttonSpecs(placed);
  const home = stickHome(layout, vp, mirror);
  // The top of the buttons beside the stick on the left, for the chat feed above them to stop
  // short of (`--touch-left-top`, #296 round 4: a two-line feed reached Crouch sideways).
  useLayoutEffect(() => {
    const root = rootRef.current;
    const hud = root?.parentElement;
    if (!root || !hud) return;
    const ids = new Set<string>(placed.filter((p) => p.stickSide).map((p) => p.def.id));
    let top = Infinity;
    for (const el of root.querySelectorAll<HTMLElement>('[data-touch-button]')) {
      if (!ids.has(el.dataset.touchButton ?? '')) continue;
      const r = el.getBoundingClientRect();
      if (r.left < window.innerWidth / 2) top = Math.min(top, r.top);
    }
    if (Number.isFinite(top)) hud.style.setProperty('--touch-left-top', `${Math.floor(top)}px`);
    else hud.style.removeProperty('--touch-left-top');
    return () => {
      hud.style.removeProperty('--touch-left-top');
    };
  }, [placed]);

  // The controller reads the newest layout through this ref (it is created once).
  const live = useRef<{
    layout: OrientationLayout;
    vp: Viewport;
    mirror: boolean;
    crouchHeld: boolean;
    home: typeof home;
    down: boolean;
  }>({
    layout,
    vp,
    mirror,
    crouchHeld,
    home,
    down: ctx.down === true && ctx.downAlone === true,
  });
  // No stick only down with nobody who can come (#397 rule 4, the supervisor's decision).
  live.current = {
    layout,
    vp,
    mirror,
    home,
    crouchHeld,
    down: ctx.down === true && ctx.downAlone === true,
  };

  const controller = useMemo(
    () =>
      new TouchController({
        sink: touchSink,
        inStickZone: (x, y) => {
          const l = live.current;
          return inStickZone(l.layout, l.vp, l.mirror, x, y);
        },
        clampStickOrigin: (x, y, out) => {
          const l = live.current;
          clampStick(l.layout, l.vp, x, y, out);
        },
        isChanneling: () => interactionStore.getState().channel !== null,
        onChange: () => {
          drawStick();
          syncSwap();
        },
      }),
    [],
  );
  controller.stick.tuning = {
    ...controller.stick.tuning,
    radius: layout.stickRadius * settings.stickScale,
  };

  /** Follow whether a weapon is in hand, once no finger holds either shared slot. */
  function syncSwap() {
    const s = swap.current!;
    const held = movedRef.current.some((id) => controller.pressed.has(id));
    if (s.update(armedRef.current, held, now())) setSwapped(s.swapped);
    // Use beside Attack: never moved under a finger, nor while a channel runs from it.
    const b = besideRef.current!;
    const heldBeside =
      MOVED_ON_GATHER_BESIDE.some((id) => controller.pressed.has(id)) ||
      interactionStore.getState().channel !== null;
    if (b.update(wantBesideRef.current, heldBeside, now())) setBeside(b.on);
  }
  useEffect(() => syncSwap(), [ctx.armed, ctx.interact, ctx.threat, channeling]);

  function sayTired(el: HTMLElement) {
    el.dataset.said = 'true';
    window.setTimeout(() => delete el.dataset.said, TIRED_WORD_MS);
  }

  function drawStick() {
    const base = baseRef.current;
    const knob = knobRef.current;
    if (!base || !knob) return;
    const s = controller.stick;
    const h = live.current.home;
    const bx = s.active ? s.originX : h.x;
    const by = s.active ? s.originY : h.y;
    const kx = s.active ? s.knobX : h.x;
    const ky = s.active ? s.knobY : h.y;
    // Written only where something changed (#412): standing still, nothing is.
    const downNow = live.current.down ? 'true' : 'false';
    if (base.dataset.down !== downNow) base.dataset.down = downNow;
    drawTouch(
      { base, knob, buttons: buttonRefs.current },
      {
        base: { x: bx, y: by },
        knob: { x: kx, y: ky },
        active: s.active,
        sprint: s.sprint,
        pressed: controller.pressed,
        crouchDown: Boolean(live.current.crouchHeld || touchSink()?.isHeld('crouch')),
        lightOn: lightShown(),
      },
      (_id, el, on) => {
        const button = el as HTMLElement;
        // A press that began on a button the player can't afford: "Too tired", once a spell.
        if (
          on &&
          button.dataset.pressed !== 'true' &&
          tired.current.press(button.dataset.afford === 'false')
        )
          sayTired(button);
      },
    );
  }

  useLayoutEffect(() => {
    const update = () => setVp(measure(rootRef.current, probeRef.current));
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  useLayoutEffect(() => drawStick());
  // The Light button shows the light as it is (#421 review): a tap is often over before the light
  // has switched, so its switch redraws the button, not only the next render or touch.
  const drawLatest = useRef(drawStick);
  drawLatest.current = drawStick;
  useEffect(() => onLightShown(() => drawLatest.current()), []);

  // The Light button follows the drawn light as it changes, not only when the overlay redraws
  // (that is on a touch, before the sim has switched: the button was one press behind).
  useEffect(
    () =>
      onLightShown(() => {
        const light = buttonRefs.current.get('flashlight');
        if (light) light.dataset.on = lightShown() ? 'true' : 'false';
      }),
    [],
  );

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const removeGuards = installTouchGuards(root);
    const local = (e: PointerEvent) => {
      const r = root.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onDown = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.(
        '[data-touch-button]',
      ) as HTMLElement | null;
      const id = el?.dataset.touchButton ?? '';
      // Just after Use and Attack swapped, a press on either is ignored (no swing for a GATHER).
      if (el && !swap.current!.accepts(id, now(), movedRef.current)) return;
      if (el && !besideRef.current!.accepts(id, now())) return;
      const takes = el && (el.dataset.visible === 'true' || el.dataset.pressHidden === 'true');
      const spec = (takes && specs.current.get(id)) || null;
      const p = local(e);
      // Down alone, there is no stick (#397 rule 4): a touch off the buttons starts nothing.
      if (!spec && live.current.down) return;
      const role = controller.down(e.pointerId, p.x, p.y, spec, spec ? id : '', e.timeStamp);
      if (role !== 'NONE') {
        e.preventDefault();
        try {
          root.setPointerCapture(e.pointerId);
        } catch {
          // A synthetic or already-ended pointer: moves still arrive while it stays over the root.
        }
      }
    };
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      controller.move(e.pointerId, p.x, p.y);
    };
    const onUp = (e: PointerEvent) =>
      controller.up(e.pointerId, e.type === 'pointercancel', e.timeStamp);
    const onBlur = () => controller.cancelAll();
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onBlur);
    return () => {
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onBlur);
      removeGuards();
      controller.dispose();
    };
  }, [controller]);

  const stickSize = layout.stickRadius * 2 * settings.stickScale;
  const rootStyle = {
    '--touch-opacity': settings.opacity,
    '--stick-size': `${stickSize}px`,
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      className={`ui-interactive ${styles.root}`}
      style={rootStyle}
      data-testid="touch-controls"
      data-orientation={orientation}
      data-mirror={mirror ? 'true' : 'false'}
      data-day={day ? 'true' : 'false'}
    >
      <div ref={probeRef} className={styles.safeProbe} aria-hidden="true" />
      <div
        ref={baseRef}
        className={styles.stickBase}
        data-testid="touch-stick"
        data-guide={asks === 'STICK' ? 'guided' : undefined}
        aria-hidden="true"
      />
      <div ref={knobRef} className={styles.stickKnob} aria-hidden="true" />
      {placed.map(({ def, x: layoutX, y: layoutY, size, corner, secondary }) => {
        const visible = buttonVisible(def, ctx);
        const { x, y } = fadePlaces.current.place(def.id, visible, layoutX, layoutY, now());
        const use = def.id === 'interact';
        // Use carries what it will do (#296 round 3): amber with the verb and its glyph when
        // something is in reach, its quiet state when nothing is.
        const verb = fightHeld ? null : promptVerb;
        const ready = use && (channeling || verb !== null);
        const label = use && channeling ? 'Stop' : use && verb ? verb : def.label;
        const icon =
          use && verb ? useIcon(promptKind, promptForm, promptTool) : handIcon(def.icon, mainHand);
        return (
          <div
            key={def.id}
            ref={(el) => {
              if (el) buttonRefs.current.set(def.id, el);
              else buttonRefs.current.delete(def.id);
            }}
            role="button"
            aria-label={label}
            aria-hidden={!visible}
            className={styles.button}
            data-touch-button={def.id satisfies TouchButtonId}
            data-testid={`touch-${def.id}`}
            data-visible={visible ? 'true' : 'false'}
            // Block's hidden press gives way while Use stands in its spot (#296 round 7).
            data-press-hidden={def.pressWhenHidden && !beside ? 'true' : 'false'}
            data-beside={beside && use ? 'true' : undefined}
            data-primary={corner ? 'true' : 'false'}
            data-secondary={secondary ? 'true' : 'false'}
            data-ready={ready ? 'true' : 'false'}
            data-blocked={blockedUse(use, ready, promptBlocked) ? 'true' : undefined}
            // #397 rule 5: the control the guide asks for is the one gold thing; others are calm.
            data-guide={guideLight(
              asks,
              def.id,
              visible && (!use || (ready && !blockedUse(use, ready, promptBlocked))),
            ).toLowerCase()}
            // Attack is gold exactly while a blow would land (#397 G: sideways the diamond can be
            // covered while a blow lands), and never beside a lit REVIVE (#397 review C).
            data-hot={attackHot(blowLands, reviveArmed) ? 'true' : 'false'}
            data-channel={use && channel ? 'true' : undefined}
            data-quiet={use && interactQuiet(ctx) ? 'true' : 'false'}
            data-afford={(cant & (CANT_BY_BUTTON[def.id] ?? 0)) !== 0 ? 'false' : 'true'}
            data-waiting={def.id === 'attack' && attackWaiting ? 'true' : undefined}
            style={{
              width: size,
              height: size,
              // left/top, not a transform: the pressed and hidden looks scale the button, and a
              // scale would also scale a translate (the button would jump toward the corner).
              left: x - size / 2,
              top: y - size / 2,
              // #296 round 7: its own slightly rough rim (a fixed cut per button, by its place).
              ['--disc-mask' as string]: discMask(size, TOUCH_BUTTONS.indexOf(def)),
            }}
          >
            <TouchGlyph
              name={icon}
              size={corner ? Math.round(size * CORNER_GLYPH) : smallGlyphSize(icon)}
            />
            <span className={styles.caption}>{label}</span>
            {use && channel && <UseProgress channel={channel} now={performance.now()} />}
            {CANT_BY_BUTTON[def.id] !== undefined && (
              <span className={styles.tiredWord} aria-hidden="true">
                Too tired
              </span>
            )}
            {use && (useNameNow ?? leavingName) && (
              <UseName
                key={useNameNow ? 'name' : 'leaving'}
                leaving={!useNameNow}
                mirror={mirror}
                oneLine={reviving}
                max={nameBesideUseWidth(layout, vp, mirror, { x, size }, stickScale, orientation)}
              >
                {useNameNow ?? leavingName}
              </UseName>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The name beside Use as it leaves (#296 round 6 review: it vanished in one frame): when the
 * prompt ends, the last name for `TAG_FADE_MS`, then null. Not when it moves back onto a tag.
 */
function useLeavingName(name: string | null, promptGone: boolean): string | null {
  const last = useRef<string | null>(name);
  const [leaving, setLeaving] = useState<string | null>(null);
  useLayoutEffect(() => {
    const was = last.current;
    last.current = name;
    if (name) {
      setLeaving(null);
      return;
    }
    if (!was || !promptGone) return;
    setLeaving(was);
    const t = setTimeout(() => setLeaving((l) => (l === was ? null : l)), TAG_FADE_MS);
    return () => clearTimeout(t);
  }, [name, promptGone]);
  return leaving;
}

/**
 * The name beside Use (#296 round 4), kept off the player's drawn body each frame (#393: upright
 * in a fight a long name lay across the player). Narrowed to the room between Use and the player,
 * so it wraps onto more lines, or put above Use when that room is too small (`nameClearOfPlayer`).
 */
/**
 * Fits the name in `room` px (#393 review: a wrapped name sat in a box a third empty): one line,
 * else one line with tighter padding, else wrapped in a box as wide as its widest line.
 */
function hug(el: HTMLElement, room: number): void {
  el.style.maxWidth = `${room}px`;
  // Its width on one line, padding and all, whatever the room (its words measured unwrapped:
  // `scrollWidth` leaves out the padding on the far side of words that overflow).
  el.style.whiteSpace = 'nowrap';
  const words = document.createRange();
  words.selectNodeContents(el);
  const border = el.offsetWidth - el.clientWidth;
  const oneLine = Math.ceil(words.getBoundingClientRect().width) + 2 * USE_NAME_PAD + border;
  el.style.whiteSpace = '';
  const fit = fitUseName(oneLine, room);
  if (fit === 'ONE_LINE') return;
  el.dataset.fit = fit.toLowerCase();
  if (fit === 'TIGHT') return;
  const range = document.createRange();
  range.selectNodeContents(el);
  const widest = widestLine(Array.from(range.getClientRects()));
  if (widest > 0) el.style.width = `${Math.ceil(widest) + 2 * USE_NAME_PAD + border}px`;
}

/** The separator between a name and which way it lies (`useNameText`). */
const WHERE_SEP = ' · ';

/** The name, with which way it lies in its own part, so the overlay can drop it (#397). */
function withWhere(children: ReactNode): ReactNode {
  if (typeof children !== 'string') return children;
  const at = children.indexOf(WHERE_SEP);
  if (at < 0) return children;
  return (
    <>
      {children.slice(0, at)}
      <span data-part="where">{children.slice(at)}</span>
    </>
  );
}

/** How many lines the name in `el` takes at `width` px (its box), then laid out as before. */
function linesAt(el: HTMLElement, width: number, max: number): number {
  const cs = getComputedStyle(el);
  const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
  const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const was = el.style.width;
  el.style.maxWidth = `${width}px`;
  el.style.width = `${width}px`;
  const lines = Math.round((el.clientHeight - pad) / line);
  el.style.width = was;
  el.style.maxWidth = `${max}px`;
  return lines;
}

/**
 * The words beside Use (#296 round 4): the thing's name, while Use carries it; out of the picture
 * with which way it lies (#397 blind review of 2ec8df25, must 8: "Camp fire" with no fire in view).
 */
export function useNameText(
  name: string | null,
  onUse: boolean,
  where: OffView | null,
): string | null {
  if (!name || !onUse) return null;
  return where ? `${name}${WHERE_SEP}${OFF_VIEW_WORDS[where]}` : name;
}

/** A drawn teammate marker's stem and disc, and how far a name beside Use keeps off it, CSS px. */
const STEM_SELECTOR = ['stem', 'badge']
  .map((p) => `[data-ping-type="status.downed"][data-mode="stem"] [data-part="${p}"]`)
  .join(', ');
const STEM_CLEAR = 6;

function UseName({
  children,
  leaving,
  mirror,
  max,
  oneLine,
}: {
  children: ReactNode;
  leaving: boolean;
  mirror: boolean;
  max: number;
  oneLine: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Drawn, the edge markers and tags keep clear of it like a HUD card (#393, the re-shoot: a
    // marker's label slid under it on the bottom edge); leaving, or not drawn, they need not.
    const keep = (on: boolean) => {
      if (on && !leaving) el.dataset.keepClear = '';
      else delete el.dataset.keepClear;
    };
    // Every layout places it (#397, the people lane on playable 7: sideways and armed, "Camp
    // fire" sat centred over Feed by CSS alone and ran under LIGHT, at 844 and at 667 wide).
    let raf = 0;
    const place = () => {
      const button = el.parentElement;
      const use = button?.getBoundingClientRect();
      if (button && use) {
        // Its size laid out at its widest (which way it lies shown), then the other buttons it
        // must keep off.
        const whereEl = el.querySelector<HTMLElement>('[data-part="where"]');
        if (whereEl) whereEl.style.display = '';
        el.style.maxWidth = `${max}px`;
        el.style.width = '';
        delete el.dataset.fit;
        const natural = { width: el.offsetWidth, height: el.offsetHeight };
        const blocked = Array.from(
          document.querySelectorAll<HTMLElement>('[data-touch-button][data-visible="true"]'),
        )
          .filter((b) => b !== button)
          .map((b) => b.getBoundingClientRect());
        // A teammate marker's stem, drawn: the name never lies across it (#397 point B).
        for (const stem of document.querySelectorAll<HTMLElement>(STEM_SELECTOR)) {
          const r = stem.getBoundingClientRect();
          if (r.height < 1 || stem.offsetParent === null) continue;
          if (Number(getComputedStyle(stem.closest('[data-layout]') ?? stem).opacity) < 0.05)
            continue;
          blocked.push(new DOMRect(r.left - STEM_CLEAR, r.top, r.width + 2 * STEM_CLEAR, r.height));
        }
        // The ring round the named thing (#397 review F, 11 upright: "Your pack" on the ring).
        const ring = namedRingBox();
        if (ring)
          blocked.push(
            new DOMRect(ring.left, ring.top, ring.right - ring.left, ring.bottom - ring.top),
          );
        const view = { width: innerWidth, height: innerHeight };
        const me = playerBox();
        let at = placeUseName(use, max, natural, me, blocked, mirror, view, oneLine, (w) =>
          linesAt(el, w, max),
        );
        // Two lines at most (#397): with no place for the whole, the name without which way it
        // lies ("· to your left").
        if (whereEl) {
          const drop = at.place === 'NONE';
          whereEl.style.display = drop ? 'none' : '';
          if (drop) {
            const short = { width: el.offsetWidth, height: el.offsetHeight };
            at = placeUseName(use, max, short, me, blocked, mirror, view, oneLine, (w) =>
              linesAt(el, w, max),
            );
          }
        }
        hug(el, at.width);
        const shift = at.place === 'ABOVE' && at.shift ? `${at.shift}px` : '';
        if (el.style.getPropertyValue('--use-name-shift') !== shift)
          el.style.setProperty('--use-name-shift', shift);
        // Above Use, a tail from its foot over Use's middle, so the name reads as Use's and
        // never as the next button's (#397 follow-up 8).
        const tail =
          at.place === 'ABOVE'
            ? `${Math.round(useNameTail(at.shift ?? 0, use.right - use.left, el.offsetWidth))}px`
            : '';
        if (el.style.getPropertyValue('--use-name-tail') !== tail)
          el.style.setProperty('--use-name-tail', tail);
        const where = at.place.toLowerCase();
        if (el.dataset.place !== where) el.dataset.place = where;
        keep(at.place !== 'NONE');
        // No pointer from the name to its ring (#397 blind review of 8bf8fb88, must 1: a loose
        // triangle on the name's edge, turned wrong, read as broken).
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [max, mirror, leaving, oneLine]);
  return (
    <span
      ref={ref}
      className={styles.useName}
      data-leaving={leaving ? 'true' : undefined}
      data-testid={leaving ? undefined : 'touch-use-name'}
      style={{ maxWidth: max }}
    >
      {withWhere(children)}
    </span>
  );
}

/**
 * Whether ATTACK is gold (#397 (c), review C and G): while a blow would land, unless REVIVE is lit
 * or held, which is then the one gold thing on screen.
 */
/**
 * Whether Use names a thing it cannot do: one that needs a tool the player lacks (#397, playing
 * 13). Then Use is never gold, guided or not; it keeps the calm look.
 */
export function blockedUse(use: boolean, ready: boolean, missingTool: boolean): boolean {
  return use && ready && missingTool;
}

export function attackHot(blowLands: boolean, reviveArmed: boolean): boolean {
  return blowLands && !reviveArmed;
}

/**
 * The buttons that fade to 35 % while REVIVE is armed and the body's place on screen is not known
 * (#397 (d)): LIGHT and JUMP, which stand over it in the column. Known: every control on it.
 */
export function yieldsToRevive(id: string, reviveArmed: boolean): boolean {
  return reviveArmed && (id === 'flashlight' || id === 'jump');
}
