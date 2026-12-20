import { useGameState } from '../../../state/game-store';
import { useViewState } from '../../../state/view-store';
import { HudChat, commsVisible } from './ChatPanel';
import { PingButton, PingOverlays } from './PingControls';

/**
 * Chat and pings in the game HUD (#87): a compact dock at the bottom right (chat log, chat and
 * ping buttons) and the ping picker. Multiplayer only; hidden in single player.
 */
export function CommsHud() {
  const mode = useGameState((s) => s.mode);
  const inventoryOpen = useViewState((s) => s.inventoryOpen);
  if (!commsVisible(mode)) return null;
  return (
    <>
      <HudChat dock={inventoryOpen ? null : <PingButton />} />
      {!inventoryOpen && <PingOverlays />}
    </>
  );
}
