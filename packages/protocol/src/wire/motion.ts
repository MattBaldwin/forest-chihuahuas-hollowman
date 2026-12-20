/**
 * The `MOTION` message on the wire (ADR 0027 §8): a player's exact motion, for the client's
 * predictor. Binary, so it costs 78 bytes instead of ~140 as msgpack with key names.
 *
 * Layout (little-endian): version:u8 flags:u8 (bit 0 = grounded) tick:u32, then float64
 * x y z yaw pitch vx vy vz stamina. Every float is sent at full precision: that is the point.
 */
import { PROTOCOL_VERSION } from '../constants';
import type { MotionMessage, PlayerMotion } from '../messages';
import { WireFormatError, WireVersionError } from './bits';

const VERSION = PROTOCOL_VERSION & 0xff;
const FLOATS = ['x', 'y', 'z', 'yaw', 'pitch', 'vx', 'vy', 'vz', 'stamina'] as const;
/** Bytes in an encoded `MOTION`. */
export const MOTION_BYTES = 1 + 1 + 4 + FLOATS.length * 8;

export function encodeMotion(tick: number, motion: PlayerMotion): Uint8Array {
  const bytes = new Uint8Array(MOTION_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, VERSION);
  view.setUint8(1, motion.grounded ? 1 : 0);
  view.setUint32(2, tick, true);
  FLOATS.forEach((key, i) => view.setFloat64(6 + i * 8, motion[key], true));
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
  const motion = { grounded: (view.getUint8(1) & 1) === 1 } as PlayerMotion;
  FLOATS.forEach((key, i) => (motion[key] = view.getFloat64(6 + i * 8, true)));
  return { type: 'MOTION', tick: view.getUint32(2, true), motion };
}
