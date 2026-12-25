import { DEFAULT_APPEARANCE, type Appearance, type BodyFrame } from '@fch/protocol';
import { DirectionalLight, Group, HemisphereLight, type Scene, type WebGLRenderer } from 'three';
import { createThreeAssetManager } from '../assets/three-loaders';
import type { LocomotionInput } from '../characters/locomotion';
import { PlayerView } from '../characters/player-view';
import { loadPlayerRigs } from '../characters/rig-loader';
import { groundHeight } from './stand-ins';
import { cycleSeconds, GAITS, type GaitName } from '../characters/gait';
import { headingOf } from '../characters/locomotion';
import { DEFAULT_MOVEMENT, stepMover, type MoverState } from '@fch/sim';

/**
 * `/lookdev?lineup=front|side|poses|gait` (#198): the proportions and pose review sheet.
 * - `front` and `side`: an adult and a teen of each body frame, standing idle.
 * - `poses`: one body (`&body=`) in each locomotion state, three-quarter on.
 * - `gait` (#231): one body through one gait cycle (`&gait=walk|jog|run|strafeLeft|strafeRight|
 *   backpedal`), `&frames=` evenly spaced phases from the left heel strike, side on.
 * - `turn` (#231): one body running with the stick up, then pushed right: the sim's own mover
 *   turns it; `&frames=` moments from the push, one every 1/30 s, seen from the game camera.
 * `&only=k` keeps just the k-th figure of a lineup.
 */
export type PoseLineup = 'front' | 'side' | 'poses' | 'gait' | 'turn';

export function poseLineupFromSearch(search: string): PoseLineup | null {
  const v = new URLSearchParams(search).get('lineup');
  return v === 'front' || v === 'side' || v === 'poses' || v === 'gait' || v === 'turn' ? v : null;
}

/** The locomotion input that plays each gait at its authored speed (#231). */
const GAIT_POSES: Record<GaitName, LocomotionInput> = {
  walk: { mode: 'WALK', speed: GAITS.walk.speed, vy: 0 },
  jog: { mode: 'WALK', speed: GAITS.jog.speed, vy: 0 },
  run: { mode: 'SPRINT', speed: GAITS.run.speed, vy: 0 },
  strafeLeft: { mode: 'WALK', speed: GAITS.strafeLeft.speed, vy: 0, heading: Math.PI / 2 },
  strafeRight: { mode: 'WALK', speed: GAITS.strafeRight.speed, vy: 0, heading: -Math.PI / 2 },
  backpedal: { mode: 'WALK', speed: GAITS.backpedal.speed, vy: 0, heading: Math.PI },
  sneak: { mode: 'CROUCH', speed: GAITS.sneak.speed, vy: 0 },
};

function gaitFromSearch(search: string): { gait: GaitName; frames: number } {
  const p = new URLSearchParams(search);
  const g = p.get('gait');
  const gait = g && g in GAITS ? (g as GaitName) : 'jog';
  const frames = Math.min(12, Math.max(2, Number(p.get('frames')) || 8));
  return { gait, frames };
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
  /** Instead of one pose: the body's motion each 1/60 s tick, played in order (its yaw too). */
  track?: readonly { pose: LocomotionInput; yaw: number }[];
}

/** Seconds running with the stick up before it is pushed right (`turn`). */
const TURN_LEAD = 1.5;

/**
 * The sim's mover, run with the stick up for `TURN_LEAD` seconds and then right, the camera
 * looking along -Z (yaw 0): each tick's locomotion input and body yaw.
 */
function turnTrack(seconds: number): { pose: LocomotionInput; yaw: number }[] {
  const dt = 1 / 60;
  let state: MoverState = {
    yaw: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    stamina: DEFAULT_MOVEMENT.staminaMax,
    sinceDrain: 0,
    exhausted: false,
    prevButtons: 0,
  };
  const out: { pose: LocomotionInput; yaw: number }[] = [];
  for (let k = 0; k < Math.round(seconds * 60); k++) {
    const right = k * dt >= TURN_LEAD;
    const r = stepMover(
      state,
      {
        seq: k + 1,
        tick: k,
        buttons: 0,
        moveX: right ? 1 : 0,
        moveY: right ? 0 : 1,
        yaw: 0,
        pitch: 0,
      },
      DEFAULT_MOVEMENT,
      dt,
    );
    state = r;
    out.push({
      pose: {
        mode: r.mode,
        speed: Math.hypot(r.vx, r.vz),
        vy: 0,
        heading: headingOf(r.vx, r.vz, r.yaw),
      },
      yaw: r.yaw,
    });
  }
  return out;
}

const IDLE: LocomotionInput = { mode: 'IDLE', speed: 0, vy: 0 };

function figures(kind: PoseLineup, body: BodyFrame): Figure[] {
  if (kind === 'turn') {
    const { frames } = gaitFromSearch(location.search);
    // From the tick before the push, one every 1/30 s.
    return [...Array(frames).keys()].map((k) => {
      const at = TURN_LEAD + k / 30;
      return { look: plain(body, false), pose: IDLE, at, track: turnTrack(at) };
    });
  }
  if (kind === 'gait') {
    const { gait, frames } = gaitFromSearch(location.search);
    const cycle = cycleSeconds(GAITS[gait]);
    // Two cycles in, so the blend has settled; then evenly through the third.
    return [...Array(frames).keys()].map((k) => ({
      look: plain(body, false),
      pose: GAIT_POSES[gait],
      at: 2 * cycle + (k / frames) * cycle,
    }));
  }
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
  // `&only=k`: just the k-th figure, framed alone (one frame of a sequence, for phone captures).
  const only = new URLSearchParams(location.search).get('only');
  const all = figures(kind, body);
  const list = only !== null && all[Number(only)] ? [all[Number(only)]!] : all;
  const spacing = kind === 'poses' || kind === 'gait' || kind === 'turn' ? 1.05 : 0.95;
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
    if (f.track) {
      // The sim's motion, tick by tick: the body turns as the sim turns it.
      for (const m of f.track) {
        view.root.rotation.y = m.yaw;
        view.update(m.pose, 1 / 60);
      }
    } else {
      // Fixed steps, the last one landing exactly on `at`.
      const steps = Math.max(1, Math.round(f.at * 60));
      for (let k = 0; k < steps; k++) view.update(f.pose, f.at / steps);
    }
    view.root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    root.add(view.root);
  });
  if (kind === 'gait' || kind === 'turn') {
    // A review light, so limbs read against the night (the sheet is for motion, not the look).
    const key = new DirectionalLight(0xfff4e6, 2.2);
    key.position.set(cx - 2, 4, z + 5);
    key.target.position.set(cx, 0.9, z);
    root.add(key, key.target, new HemisphereLight(0xc8d4e6, 0x3a3226, 1.1));
  }
  scene.add(root);
  const width = (list.length - 1) * spacing + 1.2;
  const distance = Math.max(2.6, width * 0.82);
  if (kind === 'turn') {
    // Behind and above, as the game camera looks with the stick up.
    return { position: [cx, 2.2, z + distance * 1.1], target: [cx, 0.7, z] };
  }
  return { position: [cx, 1.0, z + distance], target: [cx, 0.9, z] };
}
