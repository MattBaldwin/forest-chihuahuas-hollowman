import { PLAYABLE_BUILD } from './net/playable-build';
import { ERROR_MESSAGES } from '@fch/protocol';
import { createThreeAssetManager } from './assets/three-loaders';
import { startAudio } from './audio/audio-system';
import { zoneBundle } from './assets/zone-bundles';
import { RenderLoop } from './engine/loop';
import {
  DEFAULT_QUALITY,
  QUALITY_PRESETS,
  qualityFromSearch,
  startupQuality,
} from './engine/quality';
import { Renderer } from './engine/renderer';
import { isSoftwareRenderer } from './engine/shader-warmup';
import { PerfMonitor } from './engine/perf/perf-monitor';
import { PerfOverlay } from './engine/perf/perf-overlay';
import { hasWebGL2, showWebGL2Unavailable } from './engine/webgl';
import { TransportError } from './net/transport';
import { GraphicsContextLostError } from './engine/context-loss';
import { SINGLE_PLAYER_SEED } from './net/single-player-seed';
import { appPath, navigate, parseRoute } from './router';
import { SCENE_FACTORIES } from './scenes';
import { GAME_SCENE_ASSETS } from './scenes/game-assets';
import { loadResumeTicket } from './net/resume-ticket';
import { MULTIPLAYER_UNAVAILABLE, multiplayerAvailable } from './net/multiplayer';
import { warmSimWorker } from './net/sim-worker-pool';
import { rapierModule } from './physics/rapier-wasm';
import { warmWorldWorker } from './world-worker/client-world';
import { preloadFonts } from './ui/fonts';
import { SceneManager } from './scenes/scene-manager';
import { createAppStore } from './state/app-store';
import { loadSettings, saveSettings } from './state/settings-storage';
import { bindAgeGate, initialContentWarning, loadAgeConfirmed } from './state/age-confirmation';
import { LoadingScreen } from './ui/loading-screen';
import { mountUi } from './ui/mount';
import { DEBUG_HANDLES } from './debug';
import { glDebugFlags } from './engine/debug/gl-debug-flags';
import { pageSearch } from './page-search';
import { openingMark } from './engine/perf/load-marks';

async function boot(): Promise<void> {
  const root = document.getElementById('app') as HTMLElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  if (!hasWebGL2()) {
    showWebGL2Unavailable(root);
    return;
  }
  // Look-dev scene (#108): dev, and builds with `VITE_LOOKDEV=on` (the Pages preview, #163). Both
  // are build-time constants, so other builds drop this branch and never emit the look-dev chunk.
  // Outside dev it shows only once the player has confirmed 18+ (#93); until then the link opens
  // the menu, behind the content warning.
  if (
    (import.meta.env.DEV || import.meta.env.VITE_LOOKDEV === 'on') &&
    appPath(location.pathname).replace(/\/+$/, '') === '/lookdev' &&
    (import.meta.env.DEV || loadAgeConfirmed())
  ) {
    const { startLookdev } = await import('./lookdev/lookdev');
    await startLookdev(root);
    return;
  }
  // Dev-only character portrait sheet (#151), for quality-bar review.
  if (import.meta.env.DEV && location.pathname.replace(/\/+$/, '') === '/portraits') {
    const { startPortraits } = await import('./lookdev/portraits');
    await startPortraits(root);
    return;
  }
  // Dev-only item icon studio (#194): `scripts/item-icons/render.ts` renders the icon atlas here.
  if (import.meta.env.DEV && location.pathname.replace(/\/+$/, '') === '/item-icons') {
    const { startItemIconPage } = await import('./items/icons/render-page');
    await startItemIconPage(root);
    return;
  }
  // Dev-only ground-model bake (#352): `scripts/ground-models/bake.ts` builds items' ground models here.
  if (import.meta.env.DEV && location.pathname.replace(/\/+$/, '') === '/ground-models') {
    const { startGroundBakePage } = await import('./items/ground/bake-page');
    await startGroundBakePage(root);
    return;
  }
  const params = new URLSearchParams(pageSearch());
  const settings = loadSettings();
  // Off (and free) until the overlay or the benchmark turns it on (#156). GPU memory is counted
  // only on a page opened to measure: the tracker must be in place before the first upload.
  const measuring = params.get('stats') === '1' || params.has('bench');
  // The preset needs the renderer (a software rasterizer starts on Low, #178). Every preset
  // creates the canvas alike (`antialias: false`), so it is applied once the context exists.
  const renderer = new Renderer(root, QUALITY_PRESETS[DEFAULT_QUALITY]);
  const start = startupQuality({
    requested: params.has('quality') ? qualityFromSearch(pageSearch()) : null,
    saved: settings.qualityChosen ? settings.quality : null,
    measuring,
    software: isSoftwareRenderer(renderer.three),
  });
  const quality = start.level;
  const preset = QUALITY_PRESETS[quality];
  renderer.applyPreset(preset);
  // `?debug=gl` (#191): graphics diagnostics for a phone screenshot. Lazy, and absent otherwise.
  const glDebug = glDebugFlags();
  if (glDebug.overlay) {
    const { GlDebugOverlay } = await import('./engine/debug/gl-debug-overlay');
    new GlDebugOverlay(document.body, renderer.three, glDebug, () =>
      start.softwareDefault ? `${preset.level} (software default)` : preset.level,
    );
  }
  const monitor = new PerfMonitor(renderer.three, preset.level, { trackMemory: measuring });
  // Playable build 1 (#393): a small frame-rate number, always.
  const stats = new PerfOverlay(
    document.body,
    monitor,
    params.get('stats') === '1' || PLAYABLE_BUILD,
    PLAYABLE_BUILD && params.get('stats') !== '1',
    PLAYABLE_BUILD && params.get('stats') !== '1',
  );
  // `?bench=1`: the hands-free benchmark (#156). Lazy, so the menu bundle does not carry it.
  const benchMode = params.get('bench');
  const bench = benchMode
    ? await import('./engine/perf/bench').then(async ({ Benchmark, benchModeFromSearch }) => {
        const mode = benchModeFromSearch(pageSearch());
        // The speed test (#412): each part of the frame switched off in turn.
        if (mode === 'parts')
          return new (await import('./engine/perf/parts-test')).PartsTest({
            monitor,
            preset: preset.level,
          });
        // The clock test (#412, speed test 3): the phone's fast and slow states.
        if (mode === 'clocks')
          return new (await import('./engine/perf/clocks-test')).ClocksTest({
            monitor,
            preset: preset.level,
          });
        // Speed test 5 (#412): the forest's cures, a reload between its halves.
        if (mode === 'test5')
          return (await import('./engine/perf/test5')).speedTest5({
            monitor,
            preset: preset.level,
          });
        return mode
          ? new Benchmark({ mode, preset: preset.level, monitor, seed: SINGLE_PLAYER_SEED })
          : null;
      })
    : null;
  const assets = createThreeAssetManager(renderer.three);
  // Spatial audio (#75): armed now, unlocked by the player's first tap, click or key.
  startAudio(assets);

  const loading = new LoadingScreen(document.body);
  assets.onProgress((p) => (p.fraction < 1 ? loading.update(p) : loading.hide()));

  const route = parseRoute(location.pathname);
  // A build with no game server (the Pages preview, #163) explains, instead of trying to connect.
  const online = multiplayerAvailable();
  const store = createAppStore({
    settings: { ...settings, quality },
    softwareRenderer: start.softwareDefault,
    joinCode: online && route.name === 'JOIN' ? route.code : null,
    notice: !online && route.name === 'JOIN' ? MULTIPLAYER_UNAVAILABLE : null,
    // The benchmark too waits behind the 18+ warning on first launch (bible NN8); a browser that
    // has confirmed before goes straight in, with no input.
    contentWarning: initialContentWarning(loadAgeConfirmed()),
  });
  const ageGatePassed = bindAgeGate(store);
  store.subscribe((s, prev) => {
    if (s.settings !== prev.settings) saveSettings(s.settings);
  });

  const toMenu = (notice: string | null) => {
    store.setState({ notice });
    store.getState().goTo('MENU');
  };
  const scenes = new SceneManager(
    {
      renderer,
      assets,
      quality: preset,
      getSettings: () => store.getState().settings,
      leaveGame: toMenu,
      goTo: (scene, sceneParams) => store.getState().goTo(scene, sceneParams),
    },
    SCENE_FACTORIES,
  );
  scenes.onChange(({ id, pointer, params }) =>
    store.setState({ scene: id, pointer, sceneParams: params, loading: false, loadingTo: null }),
  );
  store.setState({
    goTo: (scene, sceneParams) => {
      if (scene === 'LOBBY' && !online) {
        toMenu(MULTIPLAYER_UNAVAILABLE);
        return;
      }
      if (scene === 'GAME') openingMark('tap');
      store.setState({ loading: true, loadingTo: scene });
      // The lobby owns /join/{CODE} (#20), also while its player is in the character builder;
      // every other scene lives at /.
      const inLobby =
        scene === 'LOBBY' || (scene === 'BUILDER' && sceneParams?.returnTo === 'LOBBY');
      if (!inLobby) navigate({ name: 'MENU' });
      if (scene !== 'MENU') store.setState({ notice: null });
      scenes.goTo(scene, sceneParams).catch((error: unknown) => {
        // A scene failed to load (e.g. the server rejected the join): back to the menu.
        console.error(error);
        toMenu(
          error instanceof TransportError || error instanceof GraphicsContextLostError
            ? error.playerMessage
            : ERROR_MESSAGES.INTERNAL,
        );
      });
    },
  });
  // The benchmark leaves the URL alone, so "Run again" reloads it under any base path (#156).
  if (!bench && (route.name === 'NOT_FOUND' || (!online && route.name === 'JOIN')))
    navigate({ name: 'MENU' }, true);

  mountUi(uiRoot, store);
  if (DEBUG_HANDLES) {
    // Debugging handle (end-to-end checks read app and game state through it).
    const { gameStore, holdPhaseForCaptures } = await import('./state/game-store');
    const { commsStore } = await import('./comms/comms-store');
    const { pinTagSpot, pinPlayerBox, playerBox, tagSize } = await import('./state/tag-store');
    const { interactionStore } = await import('./state/interaction-store');
    const { breakHudPart } = await import('./ui/hud-break');
    const { hudRenders } = await import('./ui/screens/hud-renders');
    Object.assign(window, {
      __FCH__: {
        app: store,
        game: gameStore,
        // Review captures hold the phase here, never by writing from a store subscription (#393).
        holdPhase: holdPhaseForCaptures,
        comms: commsStore,
        tag: { pin: pinTagSpot, size: tagSize, player: playerBox, pinPlayer: pinPlayerBox },
        interaction: interactionStore,
        breakHudPart,
        hudRenders,
      },
    });
    // The #336 glyphs drawn into a given element, for the check that compares their silhouettes.
    Object.assign(window, {
      __FCH_GLYPHS__: async (el: HTMLElement) =>
        (await import('./ui/touch/glyph-sheet')).mountGlyphSheet(el),
    });
  }
  if (bench) {
    // Starts the moment the gate is passed: at once if this browser confirmed 18+ before.
    void ageGatePassed.then(() => {
      bench.start();
      store.setState({ loading: true, loadingTo: 'GAME' });
      scenes
        .goTo('GAME', { mode: 'SINGLE_PLAYER', displayName: 'Bench' })
        .catch((error: unknown) => bench.fail(error));
    });
  } else {
    await scenes.goTo('MENU');
  }
  loading.hide();

  // This tab was in a multiplayer game (reload, crash): take the seat back while the server
  // still holds it. If it is gone, the menu explains. A link to a different game wins.
  // Only once the player has confirmed 18+ (#93): the warning comes before everything.
  void ageGatePassed.then(() => {
    if (bench) return;
    const resume = loadResumeTicket();
    if (
      online &&
      resume &&
      (route.name === 'MENU' || (route.name === 'JOIN' && route.code === resume.code))
    ) {
      store.getState().goTo('LOBBY', { resume });
    }
  });

  // Single player must work with the network gone once the page has loaded, so load what it
  // needs in the background now: the physics WASM (compiled once, shared with the sim worker),
  // the sim worker, the world worker, the sim for local prediction, the transport code, the
  // scenes' code (not in the menu bundle) and the game scene's assets (kept resident).
  const prepareSinglePlayer = () => {
    warmSimWorker();
    warmWorldWorker();
    void preloadFonts();
    void import('./items/icons/atlas').then((icons) => icons.preloadItemIcons());
    void import('@fch/sim').then((sim) => sim.initSim({ wasm: rapierModule() }));
    void import('./net/worker-transport');
    void import('./scenes/game-scene');
    void import('./scenes/builder-scene');
    void import('./scenes/lobby-scene');
    for (const ref of GAME_SCENE_ASSETS) void assets.acquire(ref).catch(() => undefined);
    // The camp's ring: the only zone bundle the first playable moment needs (#31). The others
    // stream in game as the camera nears them.
    for (const ref of assets.bundleRefs(zoneBundle(1)))
      void assets.acquire(ref).catch(() => undefined);
  };
  setTimeout(prepareSinglePlayer, 0);

  const loop = new RenderLoop(({ dt, now }) => {
    monitor.beginFrame(now);
    scenes.frame({ dt, now });
    monitor.sceneDone();
    stats.update(monitor.sample, preset.level, store.getState().scene, () => renderer.picture);
    const sample = monitor.endFrame();
    if (sample) bench?.record(sample);
  });
  loop.start();
}

void boot();
