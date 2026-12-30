import { DEBUG_HANDLES } from '../debug';

/**
 * Whether a build has the developer console and debug overlay (#30): development and test
 * builds (`DEBUG_HANDLES`), and builds made with `VITE_DEV_CONSOLE=on`. Never otherwise: a
 * deployed build without the flag has neither. Single player then runs its commands too; a
 * server runs them only with `DEV_MODE=on`.
 */
export function devConsoleOn(debugHandles: boolean, flag: string | undefined): boolean {
  return debugHandles || flag === 'on';
}

// The same rule written out, not called, so a build without the console leaves its code out.
export const DEV_CONSOLE: boolean =
  DEBUG_HANDLES || (import.meta.env.VITE_DEV_CONSOLE as string | undefined) === 'on';

/** The key that opens and closes the console (the one left of 1 on most keyboards). */
export const DEV_CONSOLE_KEY = 'Backquote';
