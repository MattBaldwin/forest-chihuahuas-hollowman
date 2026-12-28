import { useApp } from './app-context';
import { HudBoundary } from './hud-boundary';
import { BuilderScreen } from './screens/BuilderScreen';
import { ContentWarning } from './screens/ContentWarning';
import { GameHud } from './screens/GameHud';
import { LobbyScreen } from './screens/LobbyScreen';
import { MainMenu } from './screens/MainMenu';
import { PrivacyNotice } from './screens/privacy/PrivacyNotice';
import { Placeholder } from './screens/Placeholder';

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

function Screen() {
  const scene = useApp((s) => s.scene);
  const loading = useApp((s) => s.loading);
  if (loading) return null;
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
