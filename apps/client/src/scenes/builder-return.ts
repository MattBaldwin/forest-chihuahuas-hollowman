/**
 * Where the builder goes back to: the lobby it was opened from, or the main menu. Its own module so
 * the menu's `BuilderScreen` can read it without pulling the builder scene (three.js, the rigs)
 * into the menu chunk (#161).
 */
export function builderReturn(params: Readonly<Record<string, unknown>>): 'LOBBY' | 'MENU' {
  return params.returnTo === 'LOBBY' ? 'LOBBY' : 'MENU';
}
