import { createThreeAssetManager } from './assets/three-loaders';
import { RenderLoop } from './engine/loop';
import { QUALITY_PRESETS, qualityFromSearch } from './engine/quality';
import { Renderer } from './engine/renderer';
import { StatsOverlay } from './engine/stats';
import { hasWebGL2, showWebGL2Unavailable } from './engine/webgl';
import { navigate, parseRoute } from './router';
import { SCENE_FACTORIES } from './scenes';
import { SceneManager } from './scenes/scene-manager';
import { createAppStore } from './state/app-store';
import { loadSettings, saveSettings } from './state/settings-storage';
import { LoadingScreen } from './ui/loading-screen';
import { mountUi } from './ui/mount';

async function boot(): Promise<void> {
  const root = document.getElementById('app') as HTMLElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  if (!hasWebGL2()) {
    showWebGL2Unavailable(root);
    return;
  }
  // Dev-only look-dev scene (#108). The DEV check is a build-time constant, so
  // production builds drop this branch and never emit the look-dev chunk.
  if (import.meta.env.DEV && location.pathname.replace(/\/+$/, '') === '/lookdev') {
    const { startLookdev } = await import('./lookdev/lookdev');
    await startLookdev(root);
    return;
  }
  const params = new URLSearchParams(location.search);
  const settings = loadSettings();
  const quality = params.has('quality') ? qualityFromSearch(location.search) : settings.quality;
  const preset = QUALITY_PRESETS[quality];
  const renderer = new Renderer(root, preset);
  const stats = new StatsOverlay(document.body, params.get('stats') === '1');
  const assets = createThreeAssetManager(renderer.three);

  const loading = new LoadingScreen(document.body);
  assets.onProgress((p) => (p.fraction < 1 ? loading.update(p) : loading.hide()));

  const route = parseRoute(location.pathname);
  const store = createAppStore({
    settings: { ...settings, quality },
    joinCode: route.name === 'JOIN' ? route.code : null,
  });
  store.subscribe((s, prev) => {
    if (s.settings !== prev.settings) saveSettings(s.settings);
  });

  const scenes = new SceneManager(
    { renderer, assets, quality: preset, getSettings: () => store.getState().settings },
    SCENE_FACTORIES,
  );
  scenes.onChange(({ id, pointer }) => store.setState({ scene: id, pointer, loading: false }));
  store.setState({
    goTo: (scene, sceneParams) => {
      store.setState({ loading: true });
      // The lobby owns /join/{CODE} (#20); every other scene lives at /.
      if (scene !== 'LOBBY') navigate({ name: 'MENU' });
      void scenes.goTo(scene, sceneParams);
    },
  });
  if (route.name === 'NOT_FOUND') navigate({ name: 'MENU' }, true);

  mountUi(uiRoot, store);
  await scenes.goTo('MENU');
  loading.hide();

  const loop = new RenderLoop(({ dt, now }) => {
    scenes.frame({ dt, now });
    stats.update(dt, renderer.three, `${preset.level} · ${store.getState().scene}`);
  });
  loop.start();
}

void boot();
