import { randomInt } from 'node:crypto';
import { generateGameCode } from '@fch/protocol';

/** Attempts before giving up; 31^6 ≈ 887M codes, so a few collisions in a row is effectively impossible. */
export const MAX_CODE_ATTEMPTS = 32;

export class CodeSpaceExhaustedError extends Error {
  constructor() {
    super(`Could not find a free game code in ${MAX_CODE_ATTEMPTS} attempts`);
    this.name = 'CodeSpaceExhaustedError';
  }
}

/** Crypto-backed index source: game codes are not part of the deterministic sim. */
export const cryptoIndex = (n: number): number => randomInt(n);

/**
 * Hands out game codes that do not collide with active rooms. `isTaken` checks rooms the
 * matchmaker already knows about; codes handed out but whose room is still being created are
 * tracked here until `release()`, so two rooms created at once cannot pick the same code.
 */
export class GameCodeAllocator {
  private readonly pending = new Set<string>();
  private readonly isTaken: (code: string) => Promise<boolean>;
  private readonly randomIndex: (n: number) => number;

  constructor(
    isTaken: (code: string) => Promise<boolean>,
    randomIndex: (n: number) => number = cryptoIndex,
  ) {
    this.isTaken = isTaken;
    this.randomIndex = randomIndex;
  }

  async allocate(): Promise<string> {
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
      const code = generateGameCode(this.randomIndex);
      if (this.pending.has(code)) continue;
      this.pending.add(code);
      if (!(await this.isTaken(code))) return code;
      this.pending.delete(code);
    }
    throw new CodeSpaceExhaustedError();
  }

  /** Call once the room is registered with the matchmaker (or failed to be created). */
  release(code: string): void {
    this.pending.delete(code);
  }
}
