/**
 * Playable build 1 (#393): this branch is never merged. Everything that exists is on from the
 * normal menu button, with no web address options: enemies, containers,
 * crafting, the camp fire, downed rules and the night's wave. Only this file and the few lines
 * that read it are the build's own; every rule stays in its lane. Unit tests (Vitest's `test`
 * mode) keep main's defaults, so they still test what main ships.
 */
export const PLAYABLE_BUILD: boolean = import.meta.env.MODE !== 'test';

/**
 * The new look (#315's stamped world) or, set false, the plain generated map: the backup if the
 * new scene can't carry the game.
 */
export const PLAYABLE_LOOK: boolean = true;

/** Wild chihuahua encounters: off until they have a real model (#323), not the look-dev stand-in. */
export const PLAYABLE_CHIHUAHUAS: boolean = false;
