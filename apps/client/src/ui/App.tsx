import { useCallback, useEffect, useState } from 'react';
import type { SceneId } from '../scenes/types';
import { useApp } from './app-context';
import { HudBoundary } from './hud-boundary';
import { BuilderScreen } from './screens/BuilderScreen';
import { ContentWarning } from './screens/ContentWarning';
import { GameHud } from './screens/GameHud';
import { LobbyScreen } from './screens/LobbyScreen';
import { MainMenu } from './screens/MainMenu';
import { PrivacyNotice } from './screens/privacy/PrivacyNotice';
import { Placeholder } from './screens/Placeholder';
import { SCENE_LOADING_DELAY_MS, SceneLoading } from './screens/SceneLoading';
import { usePrefetchLoadingPicture } from './screens/scene-loading/picture';

export function App() {
  const contentWarning = useApp((s) => s.contentWarning);
  // Until the player confirms 18+, the warning is all there is (#93): no menu, no join flow.
  if (contentWarning === 'GATE' || contentWarning === 'DECLINED') return <ContentWarning />;
  return (
    <>
      {/* A screen that throws is tried again rather than leaving a blank page (#404). */}
      <HudBoundary name="screen" always>
        <Screen />
      </HudBoundary>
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
  // The loading screen's picture is fetched while a screen a game starts from is up, so it is
  // there at the tap.
  usePrefetchLoadingPicture(!loading && HELD.has(scene));
  // The tapped screen stays under the loading screen until it has melted in over it: told by the
  // fade's own end, not a timer, which a busy CPU would fire early.
  const [covered, setCovered] = useState(false);
  useEffect(() => setCovered(false), [loading]);
  // Once the next scene is up, the loading screen melts out over it rather than being cut, and
  // goes when the fade ends.
  const [lingering, setLingering] = useState(false);
  useEffect(() => {
    if (loading) setLingering(late);
  }, [loading, late]);
  const leaving = lingering && !loading;
  const cover = useCallback(() => setCovered(true), []);
  const endLinger = useCallback(() => setLingering(false), []);
  const to = useLast(loadingTo);
  const screen = !loading || (!covered && HELD.has(scene)) ? <SceneScreen scene={scene} /> : null;
  return (
    <>
      {screen}
      {(loading || leaving) && (
        <SceneLoading
          to={to}
          shown={late || leaving}
          leaving={leaving}
          onCovered={cover}
          onGone={endLinger}
        />
      )}
    </>
  );
}

/** The last value that wasn't null: the scene being loaded, still named while it melts out. */
function useLast<T>(value: T | null): T | null {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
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
