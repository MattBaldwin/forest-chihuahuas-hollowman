import { DEFAULT_APPEARANCE, type Appearance, BODY_FRAMES } from '@fch/protocol';
import { SKIN_TONE_SWATCHES } from '@fch/content';
import { Group, type Scene, type WebGLRenderer } from 'three';
import { createThreeAssetManager } from '../assets/three-loaders';
import { PlayerView } from '../characters/player-view';
import { loadPlayerRigs } from '../characters/rig-loader';
import { groundHeight } from './stand-ins';

/** Where the skin-tone lineup stands: around the fire, or out in the moonlight. */
export type SkinLineupLight = 'fire' | 'moon';

/**
 * The lineup's centre and camera, per light. By the fire, the row stands a few steps beyond the
 * fire from the camera, faces lit by it. In the moonlight it stands in the clearing outside the
 * fire radius (9 m), on the side away from the moon, so the moon lights the faces.
 */
const PLACES: Record<
  SkinLineupLight,
  { center: [number, number]; camera: [number, number, number] }
> = {
  fire: { center: [0, 0], camera: [0, 2.9, 4.8] },
  moon: { center: [5.2, 9.6], camera: [3.0, 2.9, 5.6] },
};

/** How far beyond the centre (away from the camera) the row stands, at its middle. */
const ROW_DEPTH: Record<SkinLineupLight, number> = { fire: 2.6, moon: 0 };

export function skinLineupFromSearch(search: string): SkinLineupLight | null {
  const v = new URLSearchParams(search).get('skins');
  return v === 'fire' || v === 'moon' ? v : null;
}

/** One look per skin tone, alternating body frames, in plain matching clothes. */
export function lineupLooks(): Appearance[] {
  return SKIN_TONE_SWATCHES.map((skinTone, i) => ({
    ...structuredClone(DEFAULT_APPEARANCE),
    bodyFrame: BODY_FRAMES[i % BODY_FRAMES.length]!,
    skinTone,
    hair: { style: 'SHORT', color: '#2a1d14' },
  }));
}

/**
 * Look-dev check for issue #136 (`/lookdev?skins=fire|moon`): every builder skin swatch on a
 * character, standing in an arc around the fire or out in the moonlight, facing the camera.
 * Returns the free camera that frames them.
 */
export async function addSkinLineup(
  scene: Scene,
  renderer: WebGLRenderer,
  light: SkinLineupLight,
): Promise<{ position: [number, number, number]; target: [number, number, number] }> {
  const rigs = await loadPlayerRigs(createThreeAssetManager(renderer));
  const { center, camera } = PLACES[light];
  const root = new Group();
  const looks = lineupLooks();
  // A row across the camera's view, curved slightly toward it, everyone facing the camera.
  const fx = center[0] - camera[0];
  const fz = center[1] - camera[2];
  const len = Math.hypot(fx, fz);
  const forward = [fx / len, fz / len] as const;
  const right = [-forward[1], forward[0]] as const;
  looks.forEach((look, i) => {
    const t = (i / (looks.length - 1)) * 2 - 1;
    const across = t * 3.4;
    const depth = ROW_DEPTH[light] + 0.9 * (1 - t * t);
    const x = center[0] + right[0] * across + forward[0] * depth;
    const z = center[1] + right[1] * across + forward[1] * depth;
    const view = new PlayerView(rigs);
    view.setAppearance(look);
    view.root.position.set(x, groundHeight(x, z), z);
    view.root.rotation.y = Math.atan2(camera[0] - x, camera[2] - z) + Math.PI;
    view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 0.016);
    view.root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    root.add(view.root);
  });
  scene.add(root);
  const aim = ROW_DEPTH[light] + 0.6;
  return {
    position: camera,
    target: [center[0] + forward[0] * aim, 0.9, center[1] + forward[1] * aim],
  };
}
