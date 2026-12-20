/**
 * Dev-only character portrait sheet (`/portraits`, issue #151): both body frames, each at the four
 * fixed turntable angles (front, three-quarter, side, back), head and shoulders, in one frame.
 * It is the review material for the player-character quality bar
 * (`docs/design/visual-quality-bar.md`): every cell is drawn at the display's full pixel ratio
 * with multisampling, never cropped and scaled up.
 *
 * URL: `?hair=<HairStyle>&facialHair=<FacialHairStyle>&skin=<hex>`. The builder's lighting
 * (moonlit key, fire from the side, cold rim). `window.__portraits.ready` turns true once drawn.
 */
import {
  type Appearance,
  BODY_FRAMES,
  DEFAULT_APPEARANCE,
  FACIAL_HAIR_STYLES,
  type FacialHairStyle,
  HAIR_STYLES,
  type HairStyle,
} from '@fch/protocol';
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  HemisphereLight,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PointLight,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { createThreeAssetManager } from '../assets/three-loaders';
import { PlayerView } from '../characters/player-view';
import { loadPlayerRigs } from '../characters/rig-loader';

/** The four review angles, as `root.rotation.y` (the model faces the camera at π). */
export const PORTRAIT_ANGLES = [
  { label: 'Front', yaw: Math.PI },
  { label: 'Three-quarter', yaw: (5 * Math.PI) / 4 },
  { label: 'Side', yaw: (3 * Math.PI) / 2 },
  { label: 'Back', yaw: 0 },
] as const;

/** The look for one portrait row, from the query string (anything invalid falls back). */
export function portraitLook(search: string): Omit<Appearance, 'bodyFrame'> {
  const p = new URLSearchParams(search);
  const hair = p.get('hair') as HairStyle | null;
  const facial = p.get('facialHair') as FacialHairStyle | null;
  const skin = p.get('skin');
  return {
    ...structuredClone(DEFAULT_APPEARANCE),
    hair: {
      style: hair && HAIR_STYLES.includes(hair) ? hair : 'SHORT',
      color: DEFAULT_APPEARANCE.hair.color,
    },
    facialHair: {
      style: facial && FACIAL_HAIR_STYLES.includes(facial) ? facial : 'NONE',
      color: DEFAULT_APPEARANCE.facialHair.color,
    },
    skinTone:
      skin && /^#[0-9a-f]{6}$/i.test(skin) ? skin.toLowerCase() : DEFAULT_APPEARANCE.skinTone,
  };
}

export async function startPortraits(container: HTMLElement): Promise<void> {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setScissorTest(true);
  container.append(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color('#090c10');
  scene.add(new HemisphereLight('#c9d8e6', '#1a140f', 0.9));
  const key = new DirectionalLight('#dfe8f2', 1.9);
  key.position.set(1.5, 3, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = key.shadow.camera.bottom = -1.2;
  key.shadow.camera.right = key.shadow.camera.top = 1.2;
  key.shadow.normalBias = 0.02;
  key.target.position.set(0, 1.4, 0);
  scene.add(key, key.target);
  const fire = new PointLight('#ff7a2f', 5, 10, 2);
  fire.position.set(1.6, 0.9, 1.4);
  const rim = new PointLight('#9fb4d6', 5, 10, 2);
  rim.position.set(-1.8, 2.4, -1.6);
  scene.add(fire, rim);

  const rigs = await loadPlayerRigs(createThreeAssetManager(renderer));
  const look = portraitLook(location.search);
  const views = BODY_FRAMES.map((bodyFrame) => {
    const view = new PlayerView(rigs);
    view.setAppearance({ ...look, bodyFrame });
    view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 0);
    view.root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    view.root.visible = false;
    scene.add(view.root);
    return view;
  });

  // Head and shoulders, at eye level.
  const camera = new PerspectiveCamera(24, 1, 0.05, 20);
  const cols = PORTRAIT_ANGLES.length;
  const rows = views.length;
  const labels = document.createElement('div');
  Object.assign(labels.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    font: '600 15px sans-serif',
    color: '#c9d1d6',
  });
  document.body.append(labels);

  const draw = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const cw = w / cols;
    const ch = h / rows;
    camera.aspect = cw / ch;
    camera.updateProjectionMatrix();
    const headY = 1.5 * (look.height / 1.8);
    camera.position.set(0, headY + 0.02, 1.45);
    camera.lookAt(0, headY - 0.03, 0);
    labels.replaceChildren();
    views.forEach((view, r) => {
      view.root.visible = true;
      PORTRAIT_ANGLES.forEach((angle, c) => {
        view.root.rotation.y = angle.yaw;
        view.root.updateMatrixWorld(true);
        // WebGL's origin is the bottom-left corner.
        const x = c * cw;
        const y = h - (r + 1) * ch;
        renderer.setViewport(x, y, cw, ch);
        renderer.setScissor(x, y, cw, ch);
        renderer.render(scene, camera);
        const label = document.createElement('div');
        label.textContent = `${BODY_FRAMES[r] === 'MASCULINE' ? 'Male' : 'Female'} · ${angle.label}`;
        Object.assign(label.style, {
          position: 'absolute',
          left: `${x + 12}px`,
          top: `${r * ch + 10}px`,
        });
        labels.append(label);
      });
      view.root.visible = false;
    });
  };
  // Shadow maps and shader programs settle over the first frames; draw a few, then report.
  for (let i = 0; i < 4; i++) {
    draw();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    draw();
  });
  Object.assign(window, { __portraits: { ready: true, scene } });
}
