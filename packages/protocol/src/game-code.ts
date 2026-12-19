import { GAME_CODE_ALPHABET, GAME_CODE_LENGTH, JOIN_PATH_PREFIX } from './constants';

const CODE_PATTERN = new RegExp(`^[${GAME_CODE_ALPHABET}]{${GAME_CODE_LENGTH}}$`);

/**
 * Normalize user input into canonical code form: trims, removes spaces and
 * dashes, and upper-cases. It does not "fix" ambiguous characters such as O or 1;
 * those stay invalid so a mistyped code is rejected rather than silently remapped.
 */
export function normalizeGameCode(input: string): string {
  return input.replace(/[\s-]+/g, '').toUpperCase();
}

/** True when `code` is already canonical: exactly 6 characters from the alphabet. */
export function isValidGameCode(code: string): boolean {
  return CODE_PATTERN.test(code);
}

/** Normalize, then validate. Returns the canonical code or null. */
export function parseGameCode(input: string): string | null {
  const code = normalizeGameCode(input);
  return isValidGameCode(code) ? code : null;
}

/**
 * Generate a code. `randomIndex(n)` must return an integer in [0, n); the server
 * passes a crypto-backed source (codes are not part of the deterministic sim).
 */
export function generateGameCode(randomIndex: (n: number) => number): string {
  let code = '';
  for (let i = 0; i < GAME_CODE_LENGTH; i++) {
    const index = randomIndex(GAME_CODE_ALPHABET.length);
    const char = GAME_CODE_ALPHABET[index];
    if (char === undefined || !Number.isInteger(index)) {
      throw new RangeError(
        `randomIndex returned ${index}, expected [0, ${GAME_CODE_ALPHABET.length})`,
      );
    }
    code += char;
  }
  return code;
}

/** `/join/{CODE}` for a share link. */
export function joinPath(code: string): string {
  return `${JOIN_PATH_PREFIX}${code}`;
}

/** Extract and normalize the code from a `/join/{code}` path; null if it is not a join path. */
export function parseJoinPath(pathname: string): string | null {
  if (!pathname.startsWith(JOIN_PATH_PREFIX)) return null;
  const rest = pathname.slice(JOIN_PATH_PREFIX.length).replace(/\/+$/, '');
  if (rest.includes('/')) return null;
  return parseGameCode(decodeURIComponent(rest));
}
