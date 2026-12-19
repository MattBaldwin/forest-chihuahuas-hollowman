/**
 * Dev-only look-dev scene (`/lookdev`, #108): one small tier 1 camp at night
 * that proves the art direction in the real engine. Loaded only when
 * `import.meta.env.DEV`, so it never ships in production bundles.
 *
 * Controls: click to look, WASD to walk, F flashlight, X jump-scare burst,
 * V shoulder swap, right mouse to aim, H hide the panel, F3 stats.
 * URL: `?shot=wide|fire|hollowman|flashlight|hollowmanClose` frames a screenshot,
 * `?panel=0` hides the panel, `?quality=` picks the preset.
 */
import { Color, type MeshBasicMaterial, Scene, Vector3 } from 'three';
import { createThreeAssetManager } from '../assets/three-loaders';
import { ThirdPersonCamera } from '../camera/third-person-camera';
import { CharacterView } from '../characters/character-view';
import { loadRig } from '../characters/rig-loader';
import { PLACEHOLDER_RIG } from '../characters/rigs';
import { DustMotes } from '../engine/look/dust-motes';
import { HeightFog } from '../engine/look/height-fog';
import { FireLight, Flashlight, Moonlight, createFlashlightCookie } from '../engine/look/lights';
import { cloneLook, DEFAULT_LOOK } from '../engine/look/look-settings';
import { mergeStatic } from '../engine/look/merge-static';
import { NightSky } from '../engine/look/night-sky';
import { PostPipeline } from '../engine/look/post-pipeline';
import { RenderLoop } from '../engine/loop';
import { PALETTE } from '../engine/palette';
import { QUALITY_PRESETS, qualityFromSearch } from '../engine/quality';
import { Renderer } from '../engine/renderer';
import { StatsOverlay } from '../engine/stats';
import { PlayerInput } from '../input/player-input';
import { DEFAULT_SETTINGS } from '../state/app-store';
import { type LookdevShot, shotFromSearch, SHOTS } from './shots';
import {
  createCampfire,
  createChihuahua,
  createDeadfall,
  createGround,
  createHollowman,
  createPines,
  createStream,
  createTent,
  glow,
  groundHeight,
} from './stand-ins';
import { createTweakPanel } from './tweak-panel';

const WALK_SPEED = 2.2;

export async function startLookdev(container: HTMLElement): Promise<void> {
  const params = new URLSearchParams(location.search);
  const preset = QUALITY_PRESETS[qualityFromSearch(location.search)];
  const renderer = new Renderer(container, preset);
  const stats = new StatsOverlay(document.body, params.get('stats') !== '0');
  const assets = createThreeAssetManager(renderer.three);
  const look = cloneLook(DEFAULT_LOOK);
  const shot = shotFromSearch(location.search);

  const scene = new Scene();
  scene.background = new Color(PALETTE.night);
  const fog = new HeightFog(scene);
  const moon = new Moonlight(preset.shadowMapSize, preset.shadows);
  moon.addTo(scene);

  scene.add(createGround(), createStream(), mergeStatic(createDeadfall()));
  const pines = createPines();
  scene.add(pines.root);
  const tent = createTent();
  tent.position.set(-2.7, 0, 1.4);
  tent.rotation.y = 0.5;
  scene.add(mergeStatic(tent));

  const firePos = new Vector3(0, 0, 0);
  const campfire = createCampfire();
  scene.add(mergeStatic(campfire.root, new Set(campfire.flames)));
  const fire = new FireLight('lookdev-fire', preset.shadowMapSize, preset.shadows);
  fire.light.position.set(0, 0.7, 0);
  scene.add(fire.light);

  const chihuahua = createChihuahua();
  chihuahua.root.position.set(1.0, 0, 0.55);
  chihuahua.root.lookAt(0, 0, 0);
  scene.add(mergeStatic(chihuahua.root));

  const hollowman = createHollowman();
  const hx = -3.2;
  const hz = -9.6;
  hollowman.root.position.set(hx, groundHeight(hx, hz), hz);
  hollowman.root.lookAt(0, hollowman.root.position.y, 0);
  scene.add(mergeStatic(hollowman.root));

  const rig = await loadRig(assets, PLACEHOLDER_RIG);
  const player = new CharacterView(PLACEHOLDER_RIG, rig.source, rig.clips);
  player.setAppearance(DEFAULT_SETTINGS.appearance);
  player.root.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  scene.add(player.root);

  const flashlight = new Flashlight(createFlashlightCookie(), preset.shadowMapSize);
  flashlight.addTo(scene);
  const dust = new DustMotes();
  scene.add(dust.points);

  fog.applyTo(scene);

  const camera = new ThirdPersonCamera(undefined, preset.drawDistance);
  camera.setCollidables([...scene.children.filter((o) => o !== player.root && o !== dust.points)]);
  // Added after the collidables so the camera never collides with the sky dome.
  const sky = new NightSky(preset.drawDistance * 0.9);
  scene.add(sky.mesh);
  const post = new PostPipeline(renderer.three, scene, camera.camera);
  renderer.onResize((w, h) => {
    camera.setAspect(w / h);
    post.setSize(w, h);
  });

  const input = new PlayerInput(renderer.domElement, () => DEFAULT_SETTINGS);
  const pos = { x: 1.6, z: 3.2 };
  if (shot) {
    const s = SHOTS[shot];
    pos.x = s.player.x;
    pos.z = s.player.z;
    input.state.look = { yaw: s.player.yaw, pitch: s.player.pitch };
    flashlight.on = s.flashlight;
    if ('side' in s) input.state.shoulder = s.side;
  }

  let panel: Awaited<ReturnType<typeof createTweakPanel>> | null = null;
  if (params.get('panel') !== '0') panel = await createTweakPanel(look);
  document.addEventListener('keydown', (e) => {
    if (e.code === 'KeyF') flashlight.on = !flashlight.on;
    if (e.code === 'KeyX') post.triggerScare();
    if (e.code === 'KeyH' && panel) panel.show(panel._hidden);
  });
  const help = document.createElement('div');
  help.textContent =
    'LOOK-DEV · click to look · WASD walk · F flashlight · X scare burst · V shoulder · H panel · F3 stats';
  Object.assign(help.style, {
    position: 'fixed',
    left: '12px',
    bottom: '10px',
    font: '13px var(--font-ui, sans-serif)',
    color: PALETTE.moonlight,
    opacity: '0.7',
    pointerEvents: 'none',
  });
  if (!shot) document.body.append(help);

  // Count the whole frame (shadow maps, scene and post passes), not just the last pass.
  renderer.three.info.autoReset = false;
  let time = 0;
  const loop = new RenderLoop(({ dt }) => {
    renderer.three.info.reset();
    time += dt;
    // Visual stand-in walking for look-dev only (no game rules here).
    const { x: mx, y: my } = input.move;
    const yaw = input.state.look.yaw;
    const len = Math.hypot(mx, my);
    if (len > 0) {
      const s = (WALK_SPEED * dt) / Math.max(1, len);
      pos.x += (-Math.sin(yaw) * my + Math.cos(yaw) * mx) * s;
      pos.z += (-Math.cos(yaw) * my - Math.sin(yaw) * mx) * s;
    }
    const y = groundHeight(pos.x, pos.z);
    player.root.position.set(pos.x, y, pos.z);
    player.root.rotation.y = yaw;
    player.update({ mode: len > 0 ? 'WALK' : 'IDLE', speed: len > 0 ? WALK_SPEED : 0, vy: 0 }, dt);

    const { look: aim, aiming, shoulder } = input.state;
    const s: LookdevShot | null = shot ? SHOTS[shot] : null;
    if (s?.camera) {
      camera.camera.position.set(...s.camera.position);
      camera.camera.lookAt(...s.camera.target);
    } else {
      camera.update(
        {
          focus: { x: pos.x, y, z: pos.z },
          yaw: aim.yaw,
          pitch: aim.pitch,
          aiming,
          side: shoulder,
        },
        dt,
      );
    }

    // Flashlight held at the right hand, pointing where the camera looks.
    const fwd = new Vector3(
      -Math.sin(aim.yaw) * Math.cos(aim.pitch),
      Math.sin(aim.pitch),
      -Math.cos(aim.yaw) * Math.cos(aim.pitch),
    );
    // Held out in front of the body so the character's own mesh never shadows the beam.
    const hand = new Vector3(
      pos.x + Math.cos(aim.yaw) * 0.35,
      y + 1.2,
      pos.z - Math.sin(aim.yaw) * 0.35,
    ).addScaledVector(fwd, 0.75);
    flashlight.light.position.copy(hand);
    flashlight.light.target.position.copy(hand).addScaledVector(fwd, 10);
    flashlight.update(look);
    dust.update(flashlight.light, look.flashlight.dust, dt, time);

    fire.update(look, time);
    for (const [i, f] of campfire.flames.entries()) {
      const k = fire.level;
      f.scale.set(1, 0.85 + (k - 1) * (2 + i) + Math.sin(time * (7 + i * 3)) * 0.06, 1);
      (f.material as MeshBasicMaterial).opacity = 0.75 + (k - 1);
    }
    campfire.embers.color.copy(glow(PALETTE.ember, look.fire.emberGlow * 0.35 * fire.level));
    sky.update(look, dt, camera.camera.position);
    moon.update(look, sky.moonCover);
    moon.follow(pos.x, pos.z);
    fog.update(look, firePos, look.fire.radius, fire.level);
    post.update(look, dt);
    post.render(dt);
    stats.update(dt, renderer.three, `LOOK-DEV · ${preset.level}`);
  });
  loop.start();
  (globalThis as Record<string, unknown>).__lookdev = { ready: true, look };
}
