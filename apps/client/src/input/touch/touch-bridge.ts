/**
 * Where touch input goes (#219). The touch overlay lives in the React HUD and the `PlayerInput`
 * lives in the game scene; neither owns the other. The active `PlayerInput` registers itself here
 * as the sink, and the overlay's controller writes to whichever sink is attached (none outside a
 * game). Touch only ever produces the same intents as the keyboard and mouse.
 */

/** Actions a touch control can drive; the names are `PlayerInput`'s own action names. */
export type TouchAction =
  'attackLight' | 'attackHeavy' | 'block' | 'dodge' | 'jump' | 'crouch' | 'interact' | 'flashlight';

export interface TouchSink {
  /** Analogue stick axes (x strafe right, y forward, −1..1) and the rim sprint. */
  setTouchMove(x: number, y: number, sprint: boolean): void;
  /** A look drag in CSS px (right and down positive, like the mouse). */
  touchLook(dx: number, dy: number): void;
  /** A control went down or up. Presses are latched until the next command, as for keys. */
  touchAction(action: TouchAction, down: boolean): void;
  /**
   * A finger rests on a control that will press `action` when it lifts (#310): nothing is pressed
   * yet, but the body may already draw back for it. False when it lifts or becomes a hold.
   */
  touchReady?(action: TouchAction, ready: boolean): void;
  /** The system took the touch: a press of `action` not sent yet is taken back. */
  touchCancel?(action: TouchAction): void;
  /** Whether a held action (crouch) is down, for toggles. */
  isHeld(action: TouchAction): boolean;
}

let sink: TouchSink | null = null;

/** Attach the active sink; returns a detach that only detaches `s` (a newer sink stays). */
export function attachTouchSink(s: TouchSink): () => void {
  sink = s;
  return () => {
    if (sink === s) sink = null;
  };
}

export function touchSink(): TouchSink | null {
  return sink;
}

/** Every touch action a finger can hold down. Crouch is a toggle, not held, so it is left as is. */
const HELD: readonly TouchAction[] = [
  'attackLight',
  'attackHeavy',
  'block',
  'dodge',
  'jump',
  'interact',
  'flashlight',
];

/**
 * Let go of everything the touch controls hold (#404): the stick back to rest and every held
 * button up. For when the controls fail and their fingers can no longer be lifted: no stuck
 * walking or blocking.
 */
export function releaseTouchInput(): void {
  if (!sink) return;
  sink.setTouchMove(0, 0, false);
  for (const action of HELD) sink.touchAction(action, false);
}
