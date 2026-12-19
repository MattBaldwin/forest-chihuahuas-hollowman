import { useApp } from './app-context';
import { GameHud } from './screens/GameHud';
import { LobbyScreen } from './screens/LobbyScreen';
import { MainMenu } from './screens/MainMenu';
import { Placeholder } from './screens/Placeholder';

export function App() {
  const scene = useApp((s) => s.scene);
  const loading = useApp((s) => s.loading);
  if (loading) return null;
  switch (scene) {
    case 'MENU':
      return <MainMenu />;
    case 'LOBBY':
      return <LobbyScreen />;
    case 'BUILDER':
      return <Placeholder title="Character" detail="The character builder arrives later." />;
    case 'GAME':
      return <GameHud />;
    case 'ENDING':
      return <Placeholder title="Dawn" />;
  }
}
