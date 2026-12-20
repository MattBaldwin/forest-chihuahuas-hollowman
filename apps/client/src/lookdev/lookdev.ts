/**
 * Dev-only look-dev scene (`/lookdev`, #108): one small tier 1 camp at night
 * that proves the art direction in the real engine. Loaded only when
 * `import.meta.env.DEV`, so it never ships in production bundles.
 *
 * Controls: click to look, WASD to walk, F flashlight, X jump-scare burst,
 * V shoulder swap, right mouse to aim, H hide the panel, F3 stats.
 * URL: `?shot=wide|fire|hollowman|flashlight|hollowmanClose` frames a screenshot,
 * `?panel=0` hides the panel, `?quality=` picks the preset.
 * `?zone=<zone>` and `?phase=day|dusk|night|dawn` dress the camp in a ring's atmosphere (#27);
 * `?camera=x,y,z,tx,ty,tz` places a free camera.
 * `?demo=1` hands the scene to the demo director (#132) instead of the keyboard and mouse.
 * `?clip=hollowman` hands it to the Hollowman look-dev clip director (#137), and
 * `?sheet=hollowman` draws his model sheet in studio light.
 * `?skins=fire|moon` adds the skin-tone lineup (#136) by the fire or in the moonlight.
 * `?lineup=front|side|poses` adds the proportions and pose sheet (#198).
 * `?body=masculine|feminine` picks the player's body frame (default: the default appearance's).
 * `?hair=`, `?other=`, `?otherAt=` and `?standins=0` set up a gameplay-distance pair of players
 * (see `gameplay-pair.ts`).
 */
import { PresenceType, StopMotionType, type PresenceDef } from '@fch/content';
import { BODY_FRAMES, type BodyFrame } from '@fch/protocol';
import { lightGutter } from '@fch/sim';
import { Color, Group, type MeshBasicMaterial, Scene, Vector3 } from 'three';
import { createThreeAssetManager } from '../assets/three-loaders';
import { ThirdPersonCamera } from '../camera/third-person-camera';
import { aimFromYawPitch, PlayerFlashlight } from '../characters/player-flashlight';
import { PlayerView } from '../characters/player-view';
import { loadPlayerRigs } from '../characters/rig-loader';
import { gameContent } from '../content';
import { ContactShadows, type Footprint } from '../engine/contact-shadows';
import { hollowmanBarkMaps } from '../engine/look/bark-material';
import { HeightFog } from '../engine/look/height-fog';
import { PresenceMist } from '../engine/look/presence-mist';
import { CampfireView } from '../engine/lighting/campfire-view';
import { acquireCampfireMaps } from '../engine/lighting/campfire-maps';
import { castPointShadows, SceneLighting } from '../engine/lighting/scene-lighting';
import { Moonlight } from '../engine/look/lights';
import type { cloneLook } from '../engine/look/look-settings';
import { mergeStatic } from '../engine/look/merge-static';
import { NightSky } from '../engine/look/night-sky';
import { PostPipeline } from '../engine/look/post-pipeline';
import { RenderLoop } from '../engine/loop';
import { PALETTE } from '../engine/palette';
import { QUALITY_PRESETS, qualityFromSearch, type QualityPreset } from '../engine/quality';
import { Renderer } from '../engine/renderer';
import { StatsOverlay } from '../engine/stats';
import { PlayerInput } from '../input/player-input';
import { DEFAULT_SETTINGS } from '../state/app-store';
import { createHollowman, HollowmanPuppet, type HollowmanRig } from './hollowman';
import { type LookdevShot, orbitPoint, shotFromSearch, SHOTS } from './shots';
import { addSkinLineup, skinLineupFromSearch } from './skin-lineup';
import { addPoseLineup, poseLineupFromSearch } from './pose-lineup';
import {
  createChihuahua,
  createDeadfall,
  createGround,
  createStream,
  createTent,
  groundHeight,
  inStream,
} from './stand-ins';
import { createForest, dressGround } from './stand-in-forest';
import { createTweakPanel } from './tweak-panel';
import { configureMoonShadow } from '../engine/look/atmosphere';
import { moonShadowStrength } from '../engine/look/zone-atmosphere';
import { freeCameraFromSearch, lookdevLook } from './atmosphere-params';
import { gameplayPairFromSearch, otherAppearance, otherPlacement } from './gameplay-pair';

const WALK_SPEED = 2.2;

/** What drives the scene each frame: the keyboard and mouse, or the demo director. */
export interface LookdevControls {
  /** Player position on the ground plane. */
  pos: { x: number; z: number };
  /** Where the player (and the over-the-shoulder camera) looks. */
  aim: { yaw: number; pitch: number };
  /** Walking speed this frame, m/s (0 stands idle). */
  speed: number;
  aiming: boolean;
  side: 1 | -1;
  /** A free camera instead of over-the-shoulder. */
  freeCamera: { position: [number, number, number]; target: [number, number, number] } | null;
}

/** The look-dev scene, built and ready to step one frame at a time. */
export interface LookdevWorld {
  readonly renderer: Renderer;
  readonly scene: Scene;
  readonly camera: ThirdPersonCamera;
  readonly post: PostPipeline;
  /** The player's held flashlight (`on` switches it). */
  readonly flashlight: PlayerFlashlight;
  /** Every local light (campfire, flashlights) under the preset's light budget. */
  readonly lighting: SceneLighting;
  readonly look: ReturnType<typeof cloneLook>;
  readonly controls: LookdevControls;
  /**
   * The Hollowman: his rig (`root`, `eyes`), the stop-motion puppet that poses it, and his
   * presence (fog, mist and a guttering fire while `root` is visible).
   */
  readonly hollowman: HollowmanRig & { puppet: HollowmanPuppet; presence: PresenceDef };
  /** The chihuahua stand-in (merged) and its eye material. */
  readonly chihuahua: { root: Group; eyes: MeshBasicMaterial };
  /** A second player (`?other=`), standing idle where `otherAt` puts it; null without one. */
  readonly other: { root: Group; place(x: number, z: number, yaw: number): void } | null;
  /** Advance the scene by `dt` seconds; draw it unless `render` is false. */
  frame(dt: number, render?: boolean): void;
}

export async function createLookdevWorld(
  container: HTMLElement,
  preset: QualityPreset,
  onDrawn?: (dt: number) => void,
): Promise<LookdevWorld> {
  const renderer = new Renderer(container, preset);
  const assets = createThreeAssetManager(renderer.three);
  const look = lookdevLook(location.search);
  const pair = gameplayPairFromSearch(location.search);

  const scene = new Scene();
  scene.background = new Color(PALETTE.night);
  const fog = new HeightFog(scene);
  const moon = new Moonlight(preset.shadowMapSize, preset.shadows);
  configureMoonShadow(moon, preset);
  moon.addTo(scene);

  scene.add(
    dressGround(createGround(), 180, renderer.three),
    createStream(),
    mergeStatic(createDeadfall()),
  );
  const forest = createForest(groundHeight, inStream, renderer.three);
  scene.add(forest.root);
  const tent = createTent();
  tent.position.set(-2.7, 0, 1.4);
  tent.rotation.y = 0.5;
  if (pair.standins) scene.add(mergeStatic(tent));

  const firePos = new Vector3(0, 0, 0);
  // The game's own campfire (#28), not a stand-in.
  const campfire = new CampfireView('lookdev-fire', await acquireCampfireMaps(assets));
  scene.add(campfire.root);
  // Lights, beams and embers live in their own group, so the camera never collides with them.
  const fx = new Group();
  fx.name = 'lighting';
  scene.add(fx);
  const lighting = new SceneLighting(fx, { quality: preset, groundAt: groundHeight });
  const fire = lighting.addFire({ x: 0, y: 0.7, z: 0 }, look.fire.radius);

  const chihuahuaParts = createChihuahua();
  chihuahuaParts.root.position.set(1.0, 0, 0.55);
  chihuahuaParts.root.lookAt(0, 0, 0);
  const chihuahua = { root: mergeStatic(chihuahuaParts.root), eyes: chihuahuaParts.eyes };
  chihuahua.root.visible = pair.standins;
  scene.add(chihuahua.root);

  // The Hollowman, driven by the game's stop-motion and presence content (#137). He is the real
  // creature, not a placeholder, so `?standins=0` hides him only for the gameplay-pair shots.
  const content = gameContent();
  const rig = createHollowman();
  const hx = -3.2;
  const hz = -9.6;
  const puppet = new HollowmanPuppet(
    rig,
    content.require(StopMotionType, 'stop-motion.hollowman'),
    'lookdev-hollowman',
    { x: hx, z: hz, yaw: Math.atan2(-hx, -hz) },
    groundHeight,
  );
  const hollowman = {
    ...rig,
    puppet,
    presence: content.require(PresenceType, 'presence.hollowman'),
  };
  hollowman.root.visible = pair.standins;
  scene.add(hollowman.root);
  const mist = new PresenceMist();
  scene.add(mist.root);

  const rigs = await loadPlayerRigs(assets);
  const player = new PlayerView(rigs);
  player.groundAt = groundHeight;
  const appearance = {
    ...DEFAULT_SETTINGS.appearance,
    bodyFrame: bodyFrameFromSearch(location.search) ?? DEFAULT_SETTINGS.appearance.bodyFrame,
  };
  if (pair.hair) appearance.hair = { ...appearance.hair, style: pair.hair };
  player.setAppearance(appearance);
  const otherView = pair.other ? new PlayerView(rigs) : null;
  if (otherView) otherView.groundAt = groundHeight;
  otherView?.setAppearance(otherAppearance(appearance, pair.other ?? 'SHORT'));
  for (const view of [player, otherView]) {
    if (!view) continue;
    view.root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    castPointShadows(view.root);
  }
  if (otherView) scene.add(otherView.root);
  castPointShadows(hollowman.root);
  scene.add(player.root);

  const flashlight = new PlayerFlashlight(lighting, true);
  flashlight.attach(player.root); // before the fog, so the model's program is the fogged one

  // The game's contact shadow under each player's feet (#198), as in the game scene.
  const shadows = new ContactShadows();
  scene.add(shadows.mesh);
  const footprint: Footprint = { x: 0, z: 0, ground: 0, radius: 0, height: 0 };

  fog.applyTo(scene);

  const camera = new ThirdPersonCamera(undefined, preset.drawDistance);
  camera.setCollidables([
    ...scene.children.filter(
      (o) =>
        o !== player.root &&
        o !== otherView?.root &&
        o !== fx &&
        o !== hollowman.root &&
        o !== mist.root &&
        o !== shadows.mesh,
    ),
  ]);
  // Added after the collidables so the camera never collides with the sky dome.
  const sky = new NightSky(preset.drawDistance * 0.9);
  scene.add(sky.mesh);
  const post = new PostPipeline(renderer.three, scene, camera.camera, preset);
  lighting.warmUp(renderer.three, scene, camera.camera, post.sceneTarget);
  renderer.onResize((w, h) => {
    camera.setAspect(w / h);
    post.setSize(w, h);
  });

  const controls: LookdevControls = {
    pos: { x: 1.6, z: 3.2 },
    aim: { yaw: 0, pitch: 0 },
    speed: 0,
    aiming: false,
    side: 1,
    freeCamera: null,
  };

  // Count the whole frame (shadow maps, scene and post passes), not just the last pass.
  renderer.three.info.autoReset = false;
  let time = 0;
  const aimDir = new Vector3();
  const presenceAt = new Vector3();
  const frame = (dt: number, render = true) => {
    renderer.three.info.reset();
    time += dt;
    const { pos, aim } = controls;
    const y = groundHeight(pos.x, pos.z);
    player.root.position.set(pos.x, y, pos.z);
    player.root.rotation.y = aim.yaw;
    const moving = controls.speed > 0;
    player.update({ mode: moving ? 'WALK' : 'IDLE', speed: controls.speed, vy: 0 }, dt);
    otherView?.update({ mode: 'IDLE', speed: 0, vy: 0 }, dt);

    // Always run the over-the-shoulder camera, so its smoothing has settled when a free
    // camera hands back to it.
    camera.update(
      {
        focus: { x: pos.x, y, z: pos.z },
        yaw: aim.yaw,
        pitch: aim.pitch,
        aiming: controls.aiming,
        side: controls.side,
      },
      dt,
    );
    if (controls.freeCamera) {
      camera.camera.position.set(...controls.freeCamera.position);
      camera.camera.lookAt(...controls.freeCamera.target);
    }

    // The flashlight in the right hand, aimed where the camera looks.
    flashlight.update(player.root, aimFromYawPitch(aim.yaw, aim.pitch, aimDir), aim.yaw, dt);
    fire.radius = look.fire.radius;

    // The Hollowman: stop-motion head, eyes and fingers (and travel, when the puppet leads), then
    // his presence: thicker cold fog and mist around him, and the fire gutters while he stands
    // near its light's edge (its output dips; the safe radius never moves).
    const present = hollowman.root.visible;
    puppet.update(dt, [{ x: pos.x, y: y + 1.6, z: pos.z }]);
    const hp = hollowman.root.position;
    const p = hollowman.presence;
    fog.setPresence(
      presenceAt.set(hp.x, hp.y + 0.6, hp.z),
      p.fogRadius,
      present ? p.fogDensity : 0,
    );
    mist.update(hp, present ? 1 : 0, look.fog.brightness, time);
    fire.strength = present ? lightGutter(p, hp.distanceTo(firePos), look.fire.radius, time) : 1;

    shadows.begin(camera.camera.position);
    for (const view of [player, otherView]) {
      const body = view?.root.visible ? view.character : null;
      if (body) shadows.add(body.footprint(footprint));
    }
    shadows.end();

    lighting.update(look, time, camera.camera.position);
    campfire.update(time, fire.level, renderer.three.getPixelRatio());
    sky.update(look, dt, camera.camera.position);
    moon.update(look, sky.moonCover);
    moon.follow(pos.x, pos.z);
    moon.key.shadow.intensity = moonShadowStrength(
      Math.hypot(pos.x - firePos.x, pos.z - firePos.z),
      look.fire.radius,
    );
    fog.update(look, firePos, look.fire.radius, fire.level);
    post.update(look, dt);
    if (!render) return;
    post.render(dt);
    onDrawn?.(dt);
  };
  // The Hollowman's bark maps load in the background; screenshots wait for them.
  await hollowmanBarkMaps().ready;

  return {
    renderer,
    scene,
    camera,
    post,
    flashlight,
    lighting,
    look,
    controls,
    hollowman,
    chihuahua,
    other: otherView
      ? {
          root: otherView.root,
          place: (x: number, z: number, yaw: number) => {
            otherView.root.position.set(x, groundHeight(x, z), z);
            otherView.root.rotation.y = yaw;
          },
        }
      : null,
    frame,
  };
}

/** `?body=masculine|feminine` (case-insensitive), or null. */
export function bodyFrameFromSearch(search: string): BodyFrame | null {
  const raw = new URLSearchParams(search).get('body')?.toUpperCase();
  return (BODY_FRAMES as readonly string[]).includes(raw ?? '') ? (raw as BodyFrame) : null;
}

export async function startLookdev(container: HTMLElement): Promise<void> {
  const params = new URLSearchParams(location.search);
  const preset = QUALITY_PRESETS[qualityFromSearch(location.search)];
  if (params.get('demo') === '1') {
    const { startDemo } = await import('./demo/director');
    await startDemo(container, preset, params);
    return;
  }
  if (params.get('sheet') === 'hollowman') {
    const { startHollowmanSheet } = await import('./hollowman-sheet');
    await startHollowmanSheet(container);
    return;
  }
  if (params.get('clip') === 'hollowman') {
    const { startHollowmanClip } = await import('./hollowman-clip/director');
    await startHollowmanClip(container, preset, params);
    return;
  }
  const stats = new StatsOverlay(document.body, params.get('stats') !== '0');
  const shot = shotFromSearch(location.search);
  let world: LookdevWorld | null = null;
  world = await createLookdevWorld(container, preset, (dt) => {
    if (world) stats.update(dt, world.renderer.three, `LOOK-DEV · ${preset.level}`);
  });
  const { controls, flashlight, post, look, renderer } = world;

  const input = new PlayerInput(renderer.domElement, () => DEFAULT_SETTINGS);
  let shotWalk = 0;
  if (shot) {
    const s: LookdevShot = SHOTS[shot];
    controls.pos.x = s.player.x;
    controls.pos.z = s.player.z;
    input.state.look = { yaw: s.player.yaw, pitch: s.player.pitch };
    flashlight.on = s.flashlight;
    if (s.side) input.state.shoulder = s.side;
    controls.freeCamera = s.camera ?? null;
    if (s.orbit) {
      const at = { ...s.player, y: groundHeight(s.player.x, s.player.z) };
      controls.freeCamera = {
        position: orbitPoint(at, s.orbit.position),
        target: orbitPoint(at, s.orbit.target),
      };
    }
    shotWalk = s.walk ?? 0;
  }
  if (world.other) {
    const at = otherPlacement(
      { ...controls.pos, yaw: input.state.look.yaw },
      gameplayPairFromSearch(location.search).otherAt,
    );
    world.other.place(at.x, at.z, at.yaw);
  }
  const camera = freeCameraFromSearch(location.search);
  if (camera) controls.freeCamera = camera;
  const skins = skinLineupFromSearch(location.search);
  if (skins) {
    // Lit by the fire or the moon alone.
    flashlight.on = false;
    controls.freeCamera = await addSkinLineup(world.scene, renderer.three, skins);
  }

  const lineup = poseLineupFromSearch(location.search);
  if (lineup) {
    // The sheet only: the walking stand-in steps out of frame, its light off.
    flashlight.on = false;
    controls.pos.x = 40;
    controls.pos.z = 40;
    controls.freeCamera = await addPoseLineup(
      world.scene,
      renderer.three,
      lineup,
      bodyFrameFromSearch(location.search) ?? 'MASCULINE',
    );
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

  const frame = world.frame;
  const loop = new RenderLoop(({ dt }) => {
    // Visual stand-in walking for look-dev only (no game rules here).
    const { x: mx, y: my } = input.move;
    const yaw = input.state.look.yaw;
    const len = Math.hypot(mx, my);
    if (len > 0) {
      const s = (WALK_SPEED * dt) / Math.max(1, len);
      controls.pos.x += (-Math.sin(yaw) * my + Math.cos(yaw) * mx) * s;
      controls.pos.z += (-Math.cos(yaw) * my - Math.sin(yaw) * mx) * s;
    }
    controls.speed = len > 0 ? WALK_SPEED : shotWalk;
    controls.aim = input.state.look;
    controls.aiming = input.state.aiming;
    controls.side = input.state.shoulder;
    frame(dt);
  });
  loop.start();
  (globalThis as Record<string, unknown>).__lookdev = {
    ready: true,
    look,
    /**
     * Step one frame by hand, for offline clips (`scripts/flashlight-clip.ts`): stops the real-time
     * loop, places the player, sets its walk speed and aim, and renders exactly `dt` seconds.
     */
    step: (
      dt: number,
      drive: {
        x: number;
        z: number;
        speed: number;
        yaw: number;
        pitch: number;
        /** A camera in the player's frame (right, up, forward; see `orbitPoint`) at yaw `yaw`. */
        orbit?: { position: readonly number[]; target: readonly number[]; yaw: number };
      },
    ) => {
      loop.stop();
      help.remove();
      if (drive.orbit) {
        const at = {
          x: drive.x,
          y: groundHeight(drive.x, drive.z),
          z: drive.z,
          yaw: drive.orbit.yaw,
        };
        const [px, py, pz] = drive.orbit.position as [number, number, number];
        const [tx, ty, tz] = drive.orbit.target as [number, number, number];
        controls.freeCamera = {
          position: orbitPoint(at, [px, py, pz]),
          target: orbitPoint(at, [tx, ty, tz]),
        };
      }
      controls.pos.x = drive.x;
      controls.pos.z = drive.z;
      controls.speed = drive.speed;
      input.state.look = { yaw: drive.yaw, pitch: drive.pitch };
      controls.aim = input.state.look;
      controls.aiming = false;
      controls.side = input.state.shoulder;
      frame(dt);
    },
    /** Whole-frame renderer counts, for the before/after numbers in lighting PRs. */
    info: () => {
      const { calls, triangles } = renderer.three.info.render;
      return { calls, triangles, programs: renderer.three.info.programs?.length ?? 0 };
    },
  };
}
