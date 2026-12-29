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

/**
 * The starts the playable build's menu offers (owner order #308: three starts he can test), with
 * the line a player reads for each. In the new look every start begins at camp (the sim places a
 * player out in the forest only on the generated map), so these lines say so; the content's own
 * descriptions stay as they are for the test kit. Failing flashlight stays test-kit only.
 */
export const PLAYABLE_STARTS: readonly { readonly id: string; readonly line: string }[] = [
  { id: 'start-scenario.scratch', line: 'Day 1, level 1, nothing in your hands. Starts at camp.' },
  { id: 'start-scenario.midway', line: 'Day 8, level 10, good gear. Starts at camp.' },
  {
    id: 'start-scenario.endgame',
    line: 'Day 28, level 20, the best gear so far. Starts at camp; the lair isn\u2019t in this build.',
  },
];

/** The start a launch from the playable menu names, if it is one of `PLAYABLE_STARTS`. */
export function playableStart(
  params: Readonly<Record<string, unknown>>,
  playable = PLAYABLE_BUILD,
): string | null {
  if (!playable || typeof params.scenario !== 'string') return null;
  return PLAYABLE_STARTS.some((s) => s.id === params.scenario) ? params.scenario : null;
}

/**
 * A test-kit build shows the playable build's starts in place of its own with `?menu=playable`,
 * so the end-to-end tests (which need the kit's handles) can see what the published build shows.
 */
export function previewsPlayableMenu(search = globalThis.location?.search ?? ''): boolean {
  return new URLSearchParams(search).get('menu') === 'playable';
}
