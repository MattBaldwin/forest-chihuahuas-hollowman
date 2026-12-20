/**
 * Whether this build has a game server. The GitHub Pages preview (#163) is a static single-player
 * build with none (`VITE_MULTIPLAYER=off`): there, every multiplayer entry point (Host, Join, a
 * `/join/CODE` link, resuming a seat) shows `MULTIPLAYER_UNAVAILABLE` instead of trying to connect.
 */
export function multiplayerAvailable(
  env: { VITE_MULTIPLAYER?: string } = import.meta.env,
): boolean {
  return env.VITE_MULTIPLAYER?.trim().toLowerCase() !== 'off';
}

export const MULTIPLAYER_UNAVAILABLE =
  'Multiplayer needs the live server, and this preview build has none. Single Player works here.';
