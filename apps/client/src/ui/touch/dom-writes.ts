/**
 * The touch controls' per-frame drawing writes the page only where a value changed (#412): on a
 * phone, every attribute or style written makes the browser restyle, and the controls (masks,
 * shadows, over the game's canvas) were rewritten some 20 times a second standing still.
 * `domWrites.always` brings back writing every time, for the speed test's comparison.
 */
export const domWrites = { always: false };

/** The last value written, by element and key. */
const written = new WeakMap<object, Map<string, string>>();

/** What is written: an element's data attributes and its transform (or a stand-in in a test). */
interface Writable {
  dataset: Record<string, string | undefined>;
  style: { transform: string };
}

function changed(el: object, key: string, value: string): boolean {
  let seen = written.get(el);
  if (!seen) written.set(el, (seen = new Map()));
  if (!domWrites.always && seen.get(key) === value) return false;
  seen.set(key, value);
  return true;
}

/** `el.dataset[key] = value`, only if it is not already `value`. */
export function setData(el: Writable, key: string, value: string): void {
  if (changed(el, `data:${key}`, value) || el.dataset[key] !== value) el.dataset[key] = value;
}

/** `el.style[key] = value`, only if this was not the last value written there. */
export function setStyle(el: Writable, key: 'transform', value: string): void {
  if (changed(el, `style:${key}`, value)) el.style[key] = value;
}

/** What the touch controls show this frame (#412: drawn by `drawTouch`). */
export interface TouchState {
  /** Where the stick's base and knob are, in the controls' pixels. */
  base: { x: number; y: number };
  knob: { x: number; y: number };
  active: boolean;
  sprint: boolean;
  pressed: ReadonlySet<string>;
  crouchDown: boolean;
  lightOn: boolean;
}

/**
 * Draws the touch controls' state onto their elements, writing only what changed. `onButton` runs
 * for each button before its pressed state is written (the "too tired" word reads the old one).
 */
export function drawTouch(
  els: {
    base: Writable;
    knob: Writable;
    buttons: ReadonlyMap<string, Writable>;
  },
  state: TouchState,
  onButton: (id: string, el: Writable, on: boolean) => void = () => undefined,
): void {
  setStyle(els.base, 'transform', `translate3d(${state.base.x}px, ${state.base.y}px, 0)`);
  setStyle(els.knob, 'transform', `translate3d(${state.knob.x}px, ${state.knob.y}px, 0)`);
  setData(els.base, 'active', state.active ? 'true' : 'false');
  setData(els.base, 'sprint', state.sprint ? 'true' : 'false');
  for (const [id, el] of els.buttons) {
    const on = state.pressed.has(id);
    onButton(id, el, on);
    setData(el, 'pressed', on ? 'true' : 'false');
  }
  const crouch = els.buttons.get('crouch');
  if (crouch) setData(crouch, 'on', state.crouchDown ? 'true' : 'false');
  const light = els.buttons.get('flashlight');
  if (light) setData(light, 'on', state.lightOn ? 'true' : 'false');
}
