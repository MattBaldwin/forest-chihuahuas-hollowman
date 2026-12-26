import { EnemyType } from '@fch/content';
import type { EntityId } from '@fch/protocol';
import { gameContent } from '../content';
import { enemyIdOf } from '../state/enemy-store';
import { createTransport, type GameLaunch, type PlayerProfile } from './create-transport';
import { GameSession } from './game-session';

/**
 * The one game this tab is connected to. A multiplayer connection opens in the lobby and is
 * handed to the game scene when the host starts, so it must outlive a single scene: scenes
 * open, adopt and close it through here.
 */
let current: GameSession | null = null;

/** A flier takes no room (`soft-bodies` in the sim). */
function flies(id: EntityId): boolean {
  const enemy = enemyIdOf(id);
  return enemy !== undefined && gameContent().get(EnemyType, enemy)?.flight !== undefined;
}

/** Connect to a game (closing any previous one). Rejects with a `TransportError`. */
export async function openGame(launch: GameLaunch, player: PlayerProfile): Promise<GameSession> {
  closeGame();
  const { transport, interpolationDelayMs } = await createTransport(launch, player);
  const session = new GameSession(transport, { interpolationDelayMs, passable: flies });
  try {
    await session.start();
  } catch (error) {
    session.stop();
    throw error;
  }
  current = session;
  return session;
}

/** The connected game, if any. */
export function activeGame(): GameSession | null {
  return current;
}

/** Disconnect and forget the current game. Safe to call when there is none. */
export function closeGame(): void {
  const session = current;
  current = null;
  session?.stop();
}
