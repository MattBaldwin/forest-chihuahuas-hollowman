import { DEFAULT_APPEARANCE, type Appearance, type BodyFrame } from '@fch/protocol';
import { Group, type Scene, type WebGLRenderer } from 'three';
import { createThreeAssetManager } from '../assets/three-loaders';
import type { LocomotionInput } from '../characters/locomotion';
import { PlayerView } from '../characters/player-view';
import { loadPlayerRigs } from '../characters/rig-loader';
import { groundHeight } from './stand-ins';

/**
 * `/lookdev?lineup=front|side|poses` (#198): the proportions and pose review sheet.
 * - `front` and `side`: an adult and a teen of each body frame, standing idle.
 * - `poses`: one body (`&body=`) in each locomotion state, three-quarter on.
 */
export type PoseLineup = 'front' | 'side' | 'poses';

export function poseLineupFromSearch(search: string): PoseLineup | null {
  const v = new URLSearchParams(search).get('lineup');
  return v === 'front' || v === 'side' || v === 'poses' ? v : null;
}

const plain = (bodyFrame: BodyFrame, teen: boolean): Appearance => ({
  ...structuredClone(DEFAULT_APPEARANCE),
  bodyFrame,
  ageBand: teen ? 'TEEN' : 'ADULT',
  bodyType: teen ? 'SLIGHT' : 'AVERAGE',
  height: teen ? 1.6 : bodyFrame === 'FEMININE' ? 1.7 : 1.8,
  hair: { style: bodyFrame === 'FEMININE' ? 'PONYTAIL' : 'SHORT', color: '#3b2a1e' },
  colors: { primary: '#7d8a7a', secondary: '#38404c', accent: '#c9a25a' },
});

interface Figure {
  look: Appearance;
  pose: LocomotionInput;
  /** Seconds of the pose played before the shot (a gait at mid-stride). */
  at: number;
}

const IDLE: LocomotionInput = { mode: 'IDLE', speed: 0, vy: 0 };

function figures(kind: PoseLineup, body: BodyFrame): Figure[] {
  if (kind !== 'poses') {
    return [
      { look: plain('MASCULINE', false), pose: IDLE, at: 0.6 },
      { look: plain('FEMININE', false), pose: IDLE, at: 0.6 },
      { look: plain('MASCULINE', true), pose: IDLE, at: 0.6 },
      { look: plain('FEMININE', true), pose: IDLE, at: 0.6 },
    ];
  }
  const look = plain(body, false);
  return [
    { look, pose: IDLE, at: 0.6 },
    { look, pose: { mode: 'WALK', speed: 3.6, vy: 0 }, at: 0.75 },
    { look, pose: { mode: 'WALK', speed: 5, vy: 0 }, at: 0.75 },
    { look, pose: { mode: 'CROUCH', speed: 0, vy: 0 }, at: 0.75 },
    { look, pose: { mode: 'CROUCH', speed: 1.7, vy: 0 }, at: 0.75 },
  ];
}

/**
 * Stand the lineup in the clearing by the fire, beyond it from the camera, and return the free
 * camera that frames it (whole bodies, at their own height).
 */
export async function addPoseLineup(
  scene: Scene,
  renderer: WebGLRenderer,
  kind: PoseLineup,
  body: BodyFrame,
): Promise<{ position: [number, number, number]; target: [number, number, number] }> {
  const rigs = await loadPlayerRigs(createThreeAssetManager(renderer));
  const root = new Group();
  const list = figures(kind, body);
  const spacing = kind === 'poses' ? 1.05 : 0.95;
  // Off to the side of the fire, which lights the row from the front left; far enough that the
  // fire, the camp's stand-in props and the chihuahua stand-in stay out of frame.
  const cx = 4.4;
  const z = -1.2;
  // Facing the camera (+Z), or side on (the poses too: grounding and strides read best there).
  const yaw = kind === 'front' ? 0 : Math.PI / 2;
  list.forEach((f, i) => {
    const x = cx + (i - (list.length - 1) / 2) * spacing;
    const view = new PlayerView(rigs);
    view.groundAt = groundHeight;
    view.setAppearance(f.look);
    view.root.position.set(x, groundHeight(x, z), z);
    view.root.rotation.y = yaw + Math.PI;
    for (let t = 0; t < f.at; t += 1 / 30) view.update(f.pose, 1 / 30);
    view.root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    root.add(view.root);
  });
  scene.add(root);
  const width = (list.length - 1) * spacing + 1.2;
  const distance = Math.max(2.6, width * 0.82);
  return { position: [cx, 1.0, z + distance], target: [cx, 0.9, z] };
}
