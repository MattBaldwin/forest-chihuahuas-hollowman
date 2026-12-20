/**
 * Dev-only character portrait sheet (`/portraits`, issue #151): both body frames, each at the four
 * fixed turntable angles (front, three-quarter, side, back), head and shoulders, in one frame.
 * It is the review material for the player-character quality bar
 * (`docs/design/visual-quality-bar.md`): every cell is drawn at the display's full pixel ratio
 * with multisampling, never cropped and scaled up.
 *
 * URL: `?hair=<HairStyle>&facialHair=<FacialHairStyle>&skin=<hex>`. The builder's lighting
 * (moonlit key, fire from the side, cold rim). `window.__portraits.ready` turns true once drawn.
 *
 * `&faces=1|2` is the face sheet instead: every builder skin swatch (eight per page), each on
 * both frames side by side, face close-ups turned slightly toward the key light.
 *
 * `&close=1..4` is a close-up face page: four skin swatches per page, each on both frames, each
 * face filling its cell. `&hero=1|2` is one face (male, female) filling the whole frame, with
 * `&yaw=front|three-quarter`. Both take `&light=fire|moon` (default: the builder's lighting):
 * a lone campfire low in front and to the side, or cold moonlight from above with no fire.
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
import { SKIN_TONE_SWATCHES } from '@fch/content';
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

/** Face-sheet page (1 or 2) from the query string, or 0 for the turntable sheet. */
export function facesPageFromSearch(search: string): number {
  const v = Number(new URLSearchParams(search).get('faces'));
  return v === 1 || v === 2 ? v : 0;
}

/** Skin swatches per face-sheet page: 4 × 4 cells, each swatch on both frames side by side. */
export const FACES_PER_PAGE = 8;

/** The skin swatches on one face-sheet page. */
export function facesPageSkins(page: number): string[] {
  return SKIN_TONE_SWATCHES.slice((page - 1) * FACES_PER_PAGE, page * FACES_PER_PAGE);
}

/** Skin swatches per close-up page (each on both frames: 2 rows of 4 faces). */
export const CLOSE_UPS_PER_PAGE = 4;

/** The close-up face pages needed for every swatch. */
export const CLOSE_UP_PAGES = Math.ceil(SKIN_TONE_SWATCHES.length / CLOSE_UPS_PER_PAGE);

export type PortraitLight = 'studio' | 'fire' | 'moon';

/** Close-up options from the query string (`close`, `hero`, `yaw`, `light`). */
export function closeUpFromSearch(search: string): {
  page: number;
  hero: number;
  yaw: number;
  light: PortraitLight;
} {
  const p = new URLSearchParams(search);
  const page = Number(p.get('close'));
  const hero = Number(p.get('hero'));
  const light = p.get('light');
  return {
    page: Number.isInteger(page) && page >= 1 && page <= CLOSE_UP_PAGES ? page : 0,
    hero: hero === 1 || hero === 2 ? hero : 0,
    yaw: Math.PI + (p.get('yaw') === 'three-quarter' ? Math.PI / 4 : 0.2),
    light: light === 'fire' || light === 'moon' ? light : 'studio',
  };
}

/** One portrait cell: which view, which skin (or the look's own), from which angle. */
interface Cell {
  frame: number;
  skin?: string;
  yaw: number;
  label: string;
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
  // `bg=bright` puts the figure against a pale backdrop, to judge its outline (a jaw, a hairline).
  const bright = new URLSearchParams(location.search).get('bg') === 'bright';
  scene.background = new Color(bright ? '#e6e1d8' : '#090c10');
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
  const close = closeUpFromSearch(location.search);
  // Night lighting for close-ups (agent's choice, after the art direction's lighting page): the
  // fire is the warmest, brightest thing, low and in front; moonlight is cold, from high up.
  if (close.light !== 'studio') {
    const ambient = scene.children.find((o) => o instanceof HemisphereLight) as HemisphereLight;
    ambient.intensity = close.light === 'fire' ? 0.15 : 0.45;
    fire.visible = close.light === 'fire';
    fire.color.set('#ff8a3d');
    fire.intensity = 2.4;
    fire.position.set(0.9, 0.7, 1.4);
    key.color.set('#a9bfe6');
    key.intensity = close.light === 'moon' ? 2.8 : 0.3;
    key.position.set(-1, 4, 2.6);
    rim.intensity = close.light === 'moon' ? 3 : 1.5;
  }

  const rigs = await loadPlayerRigs(createThreeAssetManager(renderer));
  const look = portraitLook(location.search);
  const views = BODY_FRAMES.map((bodyFrame) => {
    const view = new PlayerView(rigs);
    view.setAppearance({ ...look, bodyFrame });
    view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 0);
    view.root.traverse((o) => {
      // Hair cards cast no shadow: their coverage is in the detail map, which the shadow
      // pass doesn't read, so each would cast a solid quad. The under-layer casts the hair's.
      const named = (o as { material?: { name?: string } }).material?.name;
      o.castShadow = named !== 'HairCards';
      o.receiveShadow = true;
    });
    view.root.visible = false;
    scene.add(view.root);
    return view;
  });

  const facesPage = facesPageFromSearch(location.search);
  const closePage = close.page;
  const hero = close.hero;
  const frameName = (r: number) => (BODY_FRAMES[r] === 'MASCULINE' ? 'Male' : 'Female');
  // Turntable sheet: frames × angles. Face sheet: frames × skins, face on, turned a little.
  const skins = facesPage ? facesPageSkins(facesPage) : [];
  const faceCells: Cell[] = skins.flatMap((skin) =>
    views.map((_, frame) => ({
      frame,
      skin,
      yaw: Math.PI + 0.35,
      label: `${frameName(frame)} · ${skin}`,
    })),
  );
  const closeSkins = SKIN_TONE_SWATCHES.slice(
    (closePage - 1) * CLOSE_UPS_PER_PAGE,
    closePage * CLOSE_UPS_PER_PAGE,
  );
  const rows: Cell[][] = hero
    ? [[{ frame: hero - 1, yaw: close.yaw, label: frameName(hero - 1) }]]
    : closePage
      ? views.map((_, frame) =>
          closeSkins.map((skin) => ({
            frame,
            skin,
            yaw: close.yaw,
            label: `${frameName(frame)} · ${skin}`,
          })),
        )
      : facesPage
        ? Array.from({ length: Math.ceil(faceCells.length / 4) }, (_, r) =>
            faceCells.slice(r * 4, r * 4 + 4),
          )
        : views.map((_, frame) =>
            PORTRAIT_ANGLES.map((angle) => ({
              frame,
              yaw: angle.yaw,
              label: `${frameName(frame)} · ${angle.label}`,
            })),
          );
  const cols = hero ? 1 : closePage ? closeSkins.length : facesPage ? 4 : PORTRAIT_ANGLES.length;

  // Head and shoulders at eye level; the face sheet comes in closer.
  const camera = new PerspectiveCamera(24, 1, 0.05, 20);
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
    const ch = h / rows.length;
    camera.aspect = cw / ch;
    camera.updateProjectionMatrix();
    const headY = 1.5 * (look.height / 1.8);
    if (hero || closePage) {
      // The face fills the cell: brow to chin, ears at the edges.
      camera.position.set(0, headY + 0.13, hero ? 0.62 : 0.66);
      camera.lookAt(0, headY + 0.115, 0);
    } else if (facesPage) {
      camera.position.set(0, headY + 0.12, 0.95);
      camera.lookAt(0, headY + 0.1, 0);
    } else {
      camera.position.set(0, headY + 0.02, 1.45);
      camera.lookAt(0, headY - 0.03, 0);
    }
    labels.replaceChildren();
    rows.forEach((row, r) => {
      row.forEach((cell, c) => {
        const view = views[cell.frame]!;
        if (cell.skin) {
          view.setAppearance({ ...look, skinTone: cell.skin, bodyFrame: BODY_FRAMES[cell.frame]! });
        }
        view.root.visible = true;
        view.root.rotation.y = cell.yaw;
        view.root.updateMatrixWorld(true);
        // WebGL's origin is the bottom-left corner.
        const x = c * cw;
        const y = h - (r + 1) * ch;
        renderer.setViewport(x, y, cw, ch);
        renderer.setScissor(x, y, cw, ch);
        renderer.render(scene, camera);
        view.root.visible = false;
        const label = document.createElement('div');
        label.textContent = cell.label;
        Object.assign(label.style, {
          position: 'absolute',
          left: `${x + 12}px`,
          top: `${r * ch + 10}px`,
        });
        labels.append(label);
      });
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
