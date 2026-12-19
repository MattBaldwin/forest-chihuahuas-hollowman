import { SERVER_TICK_HZ } from '@fch/protocol';
import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  Fog,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
} from 'three';
import { createThreeAssetManager, type GLTF } from './assets/three-loaders';
import { RenderLoop } from './engine/loop';
import { QUALITY_PRESETS, qualityFromSearch } from './engine/quality';
import { Renderer } from './engine/renderer';
import { StatsOverlay } from './engine/stats';
import { TickClock } from './engine/tick-clock';
import { hasWebGL2, showWebGL2Unavailable } from './engine/webgl';
import { LoadingScreen } from './ui/loading-screen';

const root = document.getElementById('app') as HTMLElement;

async function boot(): Promise<void> {
  if (!hasWebGL2()) {
    showWebGL2Unavailable(root);
    return;
  }
  const params = new URLSearchParams(location.search);
  const preset = QUALITY_PRESETS[qualityFromSearch(location.search)];
  const renderer = new Renderer(root, preset);
  const stats = new StatsOverlay(document.body, params.get('stats') === '1');

  // Placeholder scene until the scene router (#9) and game scene take over.
  const scene = new Scene();
  scene.background = new Color('#07090b');
  scene.fog = new Fog('#0b0f12', 10, preset.drawDistance);
  const camera = new PerspectiveCamera(60, 1, 0.1, preset.drawDistance);
  camera.position.set(0, 2, 6);
  camera.lookAt(0, 0.5, 0);
  renderer.onResize((w, h) => {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  });
  scene.add(new AmbientLight('#8fa3b8', 0.3));
  const moon = new DirectionalLight('#9fb4d6', 1.2);
  moon.position.set(-4, 8, 3);
  scene.add(moon);
  const ground = new Mesh(
    new PlaneGeometry(40, 40),
    new MeshStandardMaterial({ color: '#1a1d17' }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const cube = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: '#6b4a2b' }));
  cube.position.set(-1.5, 0.5, 0);
  scene.add(cube);

  // Load the core bundle behind a loading screen, then show the CC0 placeholder model.
  const assets = createThreeAssetManager(renderer.three);
  const loading = new LoadingScreen(document.body);
  const stopProgress = assets.onProgress((p) => loading.update(p));
  await assets.loadBundle('core');
  stopProgress();
  loading.hide();
  const lantern = await assets.acquire<GLTF>('models/lantern');
  lantern.scene.scale.setScalar(0.12);
  lantern.scene.position.set(1.5, 0, 0);
  scene.add(lantern.scene);
  const lanternLight = new PointLight('#ffb15c', 4, 8, 2);
  lanternLight.position.set(1.5, 2.2, 0.6);
  scene.add(lanternLight);

  const clock = new TickClock(SERVER_TICK_HZ);
  let prevYaw = 0;
  let yaw = 0;
  const loop = new RenderLoop(({ dt }) => {
    // Pretend sim: the cube's yaw advances per tick; rendering interpolates with alpha.
    for (let i = clock.advance(dt); i > 0; i--) {
      prevYaw = yaw;
      yaw += 0.05;
    }
    cube.rotation.y = prevYaw + (yaw - prevYaw) * clock.alpha;
    renderer.render(scene, camera);
    stats.update(dt, renderer.three, `${preset.level} · tick ${clock.tick}`);
  });
  loop.start();
}

void boot();
