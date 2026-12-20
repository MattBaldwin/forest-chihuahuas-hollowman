/**
 * The `MOTION` message on the wire (ADR 0027 §8): a player's exact motion, for the client's
 * predictor. Binary, so it costs 91 bytes instead of ~200 as msgpack with key names.
 *
 * Layout (little-endian): version:u8 flags:u8 tick:u32, then float64
 * x y z yaw pitch vx vy vz stamina, then the bookkeeping (ADR 0031): action:u8 elapsed:u16
 * duration:u16 sinceDrain:float64. Flags: bit 0 grounded, bit 1 the bookkeeping is present
 * (otherwise its bytes are zero and ignored), bit 2 exhausted. Every float is sent at full
 * precision: that is the point.
 */
import { COMBAT_ACTIONS } from '../combat';
import { PROTOCOL_VERSION } from '../constants';
import type { MotionMessage, PlayerMotion } from '../messages';
import { WireFormatError, WireVersionError } from './bits';

const VERSION = PROTOCOL_VERSION & 0xff;
const FLOATS = ['x', 'y', 'z', 'yaw', 'pitch', 'vx', 'vy', 'vz', 'stamina'] as const;
const TAIL = 6 + FLOATS.length * 8;
/** Bytes in an encoded `MOTION`. */
export const MOTION_BYTES = TAIL + 1 + 2 + 2 + 8;

const GROUNDED = 1;
const BOOKKEEPING = 2;
const EXHAUSTED = 4;
const U16 = 0xffff;

export function encodeMotion(tick: number, motion: PlayerMotion): Uint8Array {
  const bytes = new Uint8Array(MOTION_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, VERSION);
  const c = motion.combat;
  const flags =
    (motion.grounded ? GROUNDED : 0) | (c ? BOOKKEEPING : 0) | (motion.exhausted ? EXHAUSTED : 0);
  view.setUint8(1, flags);
  view.setUint32(2, tick, true);
  FLOATS.forEach((key, i) => view.setFloat64(6 + i * 8, motion[key], true));
  if (c) {
    view.setUint8(TAIL, Math.max(0, COMBAT_ACTIONS.indexOf(c.action)));
    view.setUint16(TAIL + 1, Math.min(U16, Math.max(0, c.elapsed)), true);
    view.setUint16(TAIL + 3, Math.min(U16, Math.max(0, c.duration)), true);
    view.setFloat64(TAIL + 5, motion.sinceDrain ?? 0, true);
  }
  return bytes;
}

/** Throws `WireVersionError` for another protocol version, `WireFormatError` if malformed. */
export function decodeMotion(bytes: Uint8Array): MotionMessage {
  if (bytes.byteLength < 1) throw new WireFormatError('Empty MOTION');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint8(0);
  if (version !== VERSION) {
    throw new WireVersionError(`MOTION version ${version}, expected ${VERSION}`);
  }
  if (bytes.byteLength !== MOTION_BYTES) {
    throw new WireFormatError(`MOTION is ${bytes.byteLength} bytes, expected ${MOTION_BYTES}`);
  }
  const flags = view.getUint8(1);
  const motion = { grounded: (flags & GROUNDED) !== 0 } as PlayerMotion;
  FLOATS.forEach((key, i) => (motion[key] = view.getFloat64(6 + i * 8, true)));
  if (flags & BOOKKEEPING) {
    const action = COMBAT_ACTIONS[view.getUint8(TAIL)];
    if (!action) throw new WireFormatError('Unknown combat action in MOTION');
    motion.combat = {
      action,
      elapsed: view.getUint16(TAIL + 1, true),
      duration: view.getUint16(TAIL + 3, true),
    };
    motion.exhausted = (flags & EXHAUSTED) !== 0;
    motion.sinceDrain = view.getFloat64(TAIL + 5, true);
  }
  return { type: 'MOTION', tick: view.getUint32(2, true), motion };
}
