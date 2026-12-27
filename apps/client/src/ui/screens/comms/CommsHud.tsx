import { useGameState } from '../../../state/game-store';
import { useViewState } from '../../../state/view-store';
import { HudChat, commsVisible } from './ChatPanel';
import { PingButton, PingOverlays } from './PingControls';

/**
 * Chat and pings in the game HUD (#87): a compact dock at the bottom right (chat log, chat and
 * ping buttons) and the ping picker. Multiplayer only; hidden in single player. With touch
 * controls (#296 round 3) the two buttons go round into the top-right row (`dockSlot`) and the
 * idle lines become a compact feed at the top left, under the game code.
 */
export function CommsHud({ dockSlot = null }: { dockSlot?: HTMLElement | null } = {}) {
  const mode = useGameState((s) => s.mode);
  const inventoryOpen = useViewState((s) => s.inventoryOpen);
  if (!commsVisible(mode)) return null;
  return (
    <>
      <HudChat dock={inventoryOpen ? null : <PingButton />} dockSlot={dockSlot} />
      {!inventoryOpen && <PingOverlays />}
    </>
  );
}
