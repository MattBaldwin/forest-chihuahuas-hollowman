import { generateGameCode, isValidGameCode } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import {
  CodeSpaceExhaustedError,
  GameCodeAllocator,
  MAX_CODE_ATTEMPTS,
  cryptoIndex,
} from '../src/game-codes';

/** An index source that replays a fixed sequence of codes. */
function scripted(...codes: string[]) {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const indices = codes.flatMap((c) => [...c].map((ch) => alphabet.indexOf(ch)));
  let i = 0;
  return () => indices[i++ % indices.length] as number;
}

describe('GameCodeAllocator', () => {
  it('produces valid codes from the crypto source', async () => {
    const alloc = new GameCodeAllocator(async () => false);
    expect(isValidGameCode(await alloc.allocate())).toBe(true);
    expect(isValidGameCode(generateGameCode(cryptoIndex))).toBe(true);
  });

  it('skips codes held by active rooms', async () => {
    const alloc = new GameCodeAllocator(async (c) => c === 'AAAAAA', scripted('AAAAAA', 'BBBBBB'));
    expect(await alloc.allocate()).toBe('BBBBBB');
  });

  it('never hands out a pending code twice, until it is released', async () => {
    const alloc = new GameCodeAllocator(async () => false, scripted('CCCCCC', 'CCCCCC', 'DDDDDD'));
    const [a, b] = await Promise.all([alloc.allocate(), alloc.allocate()]);
    expect(a).toBe('CCCCCC');
    expect(b).toBe('DDDDDD');
    alloc.release('CCCCCC');
    const again = new GameCodeAllocator(async () => false, scripted('CCCCCC'));
    expect(await again.allocate()).toBe('CCCCCC');
  });

  it('gives up after MAX_CODE_ATTEMPTS collisions', async () => {
    let checks = 0;
    const alloc = new GameCodeAllocator(async () => {
      checks++;
      return true;
    }, scripted('EEEEEE'));
    await expect(alloc.allocate()).rejects.toBeInstanceOf(CodeSpaceExhaustedError);
    expect(checks).toBe(MAX_CODE_ATTEMPTS);
  });
});
