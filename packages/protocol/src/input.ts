import { MAX_INPUTS_PER_MESSAGE } from './constants';

/**
 * Button bit flags packed into `InputCommand.buttons`.
 * Add new buttons at the next free bit; never reuse or renumber a bit.
 */
export const INPUT_BUTTON = {
  JUMP: 1 << 0,
  SPRINT: 1 << 1,
  CROUCH: 1 << 2,
  AIM: 1 << 3,
  ATTACK_LIGHT: 1 << 4,
  ATTACK_HEAVY: 1 << 5,
  BLOCK: 1 << 6,
  DODGE: 1 << 7,
  INTERACT: 1 << 8,
  THROW: 1 << 9,
  FLASHLIGHT: 1 << 10,
} as const;
export type InputButton = keyof typeof INPUT_BUTTON;

const ALL_BUTTONS_MASK = Object.values(INPUT_BUTTON).reduce((mask, bit) => mask | bit, 0);

/**
 * One fixed-tick worth of player input. Clients send these; the sim applies them
 * in `seq` order. Movement is relative to `look.yaw` (forward = +moveY).
 */
export interface InputCommand {
  /** Per-client sequence number, strictly increasing from 1. Used for acks and reconciliation. */
  seq: number;
  /** The sim tick the client predicted this input for. */
  tick: number;
  /** Strafe right (+) / left (−), in [-1, 1]. */
  moveX: number;
  /** Forward (+) / back (−), in [-1, 1]. */
  moveY: number;
  /** Look direction in radians. Yaw is wrapped to (-PI, PI]; pitch is clamped to ±MAX_PITCH. */
  yaw: number;
  pitch: number;
  /** Bitmask of `INPUT_BUTTON` flags. */
  buttons: number;
  /**
   * How far ahead (along `yaw`, metres) the attack this command starts or continues would like to
   * step in this tick (#310); absent: not at all. A wish, like the stick: the sim caps it to what the move
   * allows. It comes from the client because the client predicts its own body and knows no other's
   * exact place; a step the authority worked out alone would be corrected every time.
   */
  step?: number;
}

/** The longest step a command may ask for (m, in one tick). */
export const MAX_STEP_IN = 0.5;

export const MAX_PITCH = (85 * Math.PI) / 180;

export function hasButton(buttons: number, button: InputButton): boolean {
  return (buttons & INPUT_BUTTON[button]) !== 0;
}

export function buttonsOf(...pressed: InputButton[]): number {
  return pressed.reduce((mask, b) => mask | INPUT_BUTTON[b], 0);
}

export function emptyInput(seq: number, tick: number): InputCommand {
  return { seq, tick, moveX: 0, moveY: 0, yaw: 0, pitch: 0, buttons: 0 };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clampUnit = (v: number) => Math.max(-1, Math.min(1, v));
const wrap = (a: number) => {
  let r = (a + Math.PI) % (2 * Math.PI);
  if (r <= 0) r += 2 * Math.PI;
  return r - Math.PI;
};

/**
 * Validate and clamp an untrusted input command (server side). Returns null for
 * anything malformed. Movement longer than 1 is normalized so diagonals are not faster.
 */
export function sanitizeInputCommand(raw: unknown): InputCommand | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!Number.isSafeInteger(r.seq) || (r.seq as number) < 1) return null;
  if (!Number.isSafeInteger(r.tick) || (r.tick as number) < 0) return null;
  if (!finite(r.moveX) || !finite(r.moveY) || !finite(r.yaw) || !finite(r.pitch)) return null;
  if (!Number.isSafeInteger(r.buttons)) return null;
  if (r.step !== undefined && !finite(r.step)) return null;
  let moveX = clampUnit(r.moveX);
  let moveY = clampUnit(r.moveY);
  const len = Math.hypot(moveX, moveY);
  if (len > 1) {
    moveX /= len;
    moveY /= len;
  }
  return {
    seq: r.seq as number,
    tick: r.tick as number,
    moveX,
    moveY,
    yaw: wrap(r.yaw),
    pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, r.pitch)),
    buttons: (r.buttons as number) & ALL_BUTTONS_MASK,
    ...(r.step !== undefined && r.step > 0 ? { step: Math.min(MAX_STEP_IN, r.step) } : {}),
  };
}

/** Validate an INPUT message's command batch; drops malformed commands, caps the batch size. */
export function sanitizeInputBatch(raw: unknown): InputCommand[] {
  if (!Array.isArray(raw)) return [];
  const out: InputCommand[] = [];
  for (const item of raw.slice(-MAX_INPUTS_PER_MESSAGE)) {
    const cmd = sanitizeInputCommand(item);
    if (cmd) out.push(cmd);
  }
  return out;
}
