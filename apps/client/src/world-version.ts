import { worldContent } from '@fch/content';
import { worldVersion, type WorldVersion } from '@fch/worldgen';
import { gameContent } from './content';

/**
 * This build's worldgen version and the hash of the content worldgen reads (#149). A multiplayer
 * client rebuilds the server's world from the seed in WELCOME, so it sends these when it hosts or
 * joins (the server refuses a mismatch with `VERSION_MISMATCH`) and checks WELCOME's against them.
 */
export function clientWorldVersion(): WorldVersion {
  return worldVersion(worldContent(gameContent()));
}
