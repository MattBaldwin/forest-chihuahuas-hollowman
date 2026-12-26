import { useEffect, useState } from 'react';
import type { SceneId } from '../scenes/types';
import { useApp } from './app-context';
import { BuilderScreen } from './screens/BuilderScreen';
import { ContentWarning } from './screens/ContentWarning';
import { GameHud } from './screens/GameHud';
import { LobbyScreen } from './screens/LobbyScreen';
import { MainMenu } from './screens/MainMenu';
import { PrivacyNotice } from './screens/privacy/PrivacyNotice';
import { Placeholder } from './screens/Placeholder';
import { SCENE_LOADING_DELAY_MS, SceneLoading } from './screens/SceneLoading';

export function App() {
  const contentWarning = useApp((s) => s.contentWarning);
  // Until the player confirms 18+, the warning is all there is (#93): no menu, no join flow.
  if (contentWarning === 'GATE' || contentWarning === 'DECLINED') return <ContentWarning />;
  return (
    <>
      <Screen />
      {contentWarning === 'REVIEW' && <ContentWarning />}
      <PrivacyNotice />
    </>
  );
}

/**
 * Screens that stay up, under `SceneLoading`'s input guard, for the first moments of a change they
 * started (#353): a quick change then goes straight to the next screen, and a slow one never shows
 * a bare backdrop. The game's HUD is not one of them: its game is being torn down.
 */
const HELD: ReadonlySet<SceneId> = new Set(['MENU', 'LOBBY', 'BUILDER']);

function Screen() {
  const scene = useApp((s) => s.scene);
  const loading = useApp((s) => s.loading);
  const loadingTo = useApp((s) => s.loadingTo);
  const late = useLate(loading, SCENE_LOADING_DELAY_MS);
  const screen = !loading || (!late && HELD.has(scene)) ? <SceneScreen scene={scene} /> : null;
  return (
    <>
      {screen}
      {loading && <SceneLoading to={loadingTo} shown={late} />}
    </>
  );
}

/** True once `on` has held for `ms`; false again as soon as it is off. */
function useLate(on: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) {
      setLate(false);
      return;
    }
    const timer = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return on && late;
}

function SceneScreen({ scene }: { scene: SceneId }) {
  switch (scene) {
    case 'MENU':
      return <MainMenu />;
    case 'LOBBY':
      return <LobbyScreen />;
    case 'BUILDER':
      return <BuilderScreen />;
    case 'GAME':
      return <GameHud />;
    case 'ENDING':
      return <Placeholder title="Dawn" />;
  }
}
