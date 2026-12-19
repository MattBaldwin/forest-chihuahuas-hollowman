import { describe, expect, it } from 'vitest';
import {
  INPUT_BUTTON,
  MAX_INPUTS_PER_MESSAGE,
  MAX_PITCH,
  buttonsOf,
  emptyInput,
  hasButton,
  sanitizeInputBatch,
  sanitizeInputCommand,
} from '../src';

const valid = { seq: 1, tick: 10, moveX: 0, moveY: 1, yaw: 0, pitch: 0, buttons: 0 };

describe('input buttons', () => {
  it('are distinct single bits', () => {
    const bits = Object.values(INPUT_BUTTON);
    expect(new Set(bits).size).toBe(bits.length);
    for (const bit of bits) expect(bit & (bit - 1)).toBe(0);
  });

  it('pack and unpack', () => {
    const b = buttonsOf('JUMP', 'SPRINT');
    expect(hasButton(b, 'JUMP')).toBe(true);
    expect(hasButton(b, 'SPRINT')).toBe(true);
    expect(hasButton(b, 'CROUCH')).toBe(false);
    expect(emptyInput(3, 7)).toEqual({ ...valid, seq: 3, tick: 7, moveY: 0 });
  });
});

describe('sanitizeInputCommand', () => {
  it('passes a valid command through', () => {
    expect(sanitizeInputCommand(valid)).toEqual(valid);
  });

  it('clamps movement and normalizes diagonals', () => {
    const cmd = sanitizeInputCommand({ ...valid, moveX: 5, moveY: 5 });
    expect(cmd?.moveX).toBeCloseTo(Math.SQRT1_2);
    expect(cmd?.moveY).toBeCloseTo(Math.SQRT1_2);
    expect(sanitizeInputCommand({ ...valid, moveX: -3, moveY: 0 })?.moveX).toBe(-1);
  });

  it('wraps yaw, clamps pitch and strips unknown button bits', () => {
    const cmd = sanitizeInputCommand({
      ...valid,
      yaw: 3 * Math.PI,
      pitch: 10,
      buttons: (1 << 30) | 1,
    });
    expect(cmd?.yaw).toBeCloseTo(Math.PI);
    expect(cmd?.pitch).toBe(MAX_PITCH);
    expect(cmd?.buttons).toBe(INPUT_BUTTON.JUMP);
  });

  it.each([
    null,
    'x',
    { ...valid, seq: 0 },
    { ...valid, seq: 1.5 },
    { ...valid, tick: -1 },
    { ...valid, moveX: Number.NaN },
    { ...valid, yaw: Infinity },
    { ...valid, pitch: '0' },
    { ...valid, buttons: 0.5 },
  ])('rejects %j', (raw) => {
    expect(sanitizeInputCommand(raw)).toBeNull();
  });
});

describe('sanitizeInputBatch', () => {
  it('drops malformed commands and keeps only the newest batch', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...valid, seq: i + 1 }));
    const out = sanitizeInputBatch([...many.slice(0, 11), { bad: true }, many[11]]);
    expect(out.length).toBeLessThanOrEqual(MAX_INPUTS_PER_MESSAGE);
    expect(out.at(-1)?.seq).toBe(12);
    expect(sanitizeInputBatch('nope')).toEqual([]);
  });
});
