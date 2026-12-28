import { pageSearch } from '../../page-search';

/**
 * `?debug=gl` (#191): a graphics diagnostics overlay for devices we cannot attach a debugger to
 * (the owner's iPhone), plus kill flags to bisect a broken frame. Everything here is inert unless
 * the URL asks for it: without `debug=gl` every flag is off, so normal play never changes.
 *
 * Kill flags (honoured only together with `debug=gl`, e.g. `?debug=gl&nopost&nofog`):
 * - `nopost`: draw the game scene straight to the canvas, skipping the night post stack;
 * - `nolut`: keep the post stack but leave out its LUT colour grade;
 * - `floatlut`: bake the LUT as 32-bit floats, as before the #191 fix (black where the device
 *   cannot filter float textures), to confirm the cause on a device;
 * - `noshadows`: turn the renderer's shadow maps off;
 * - `nofog`: zero the height fog's density.
 */
export interface GlDebugFlags {
  /** The overlay is on (`debug=gl`). */
  readonly overlay: boolean;
  readonly nopost: boolean;
  readonly nolut: boolean;
  readonly floatlut: boolean;
  readonly noshadows: boolean;
  readonly nofog: boolean;
}

export const GL_DEBUG_OFF: GlDebugFlags = {
  overlay: false,
  nopost: false,
  nolut: false,
  floatlut: false,
  noshadows: false,
  nofog: false,
};

const KILL_FLAGS = ['nopost', 'nolut', 'floatlut', 'noshadows', 'nofog'] as const;

/** Parse the flags from a query string. `debug` may list several values (`debug=gl,net`). */
export function glDebugFromSearch(search: string): GlDebugFlags {
  const params = new URLSearchParams(search);
  const debug = params
    .getAll('debug')
    .flatMap((v) => v.split(','))
    .map((v) => v.trim().toLowerCase());
  if (!debug.includes('gl')) return GL_DEBUG_OFF;
  const on = (name: string) => params.has(name) && params.get(name) !== '0';
  const flags: Record<string, boolean> = { overlay: true };
  for (const name of KILL_FLAGS) flags[name] = on(name);
  return flags as unknown as GlDebugFlags;
}

let current: GlDebugFlags | null = null;

/** The flags for this page (read once from `location.search`; all off without a `location`). */
export function glDebugFlags(): GlDebugFlags {
  current ??= typeof location === 'undefined' ? GL_DEBUG_OFF : glDebugFromSearch(pageSearch());
  return current;
}

/** The kill flags that are on, for the overlay's heading. */
export function activeKillFlags(flags: GlDebugFlags): string[] {
  return KILL_FLAGS.filter((name) => flags[name]);
}

/**
 * Render formats the paths chose, by name (`post.frameBuffer`, `post.lut`, ...). Written by the
 * render paths whether or not the overlay is on (a few map writes per scene load); only the
 * overlay reads it.
 */
export const chosenFormats = new Map<string, string>();
