/**
 * The trial's player as the game draws it (#326): the whole `CharacterView` with the flashlight, led by
 * the rules' own speeds, and how every part of it lies to its hips in each picture.
 */
import { readFileSync } from 'node:fs';
import { DEFAULT_MOVEMENT } from '@fch/sim';
import { MathUtils, Object3D, Quaternion, Texture, Vector3 } from 'three';
import { CharacterView } from '../../src/characters/character-view';
import { aimLight } from '../../src/characters/flashlight-aim';
import { FlashlightHold } from '../../src/characters/flashlight-hold';
import type { LoadedRig } from '../../src/characters/rig-loader';
import { PLAYER_RIGS } from '../../src/characters/rigs';
import {
  createFlashlightModel,
  FLASHLIGHT_LENGTH,
} from '../../src/engine/lighting/flashlight-model';
import { readBody } from '../../src/scenes/look-trial/body';
import { followFights } from '../../src/scenes/look-trial/fighting';
import { TrialPlayer } from '../../src/scenes/look-trial/player';
import { loadRealRig } from './real-rig';

/** Every joint that shows, and the light. */
export const PARTS = [
  'Torso',
  'Head',
  'UpperArmL',
  'LowerArmL',
  'HandL',
  'UpperArmR',
  'LowerArmR',
  'HandR',
  'UpperLegL',
  'LowerLegL',
  'FootL',
  'UpperLegR',
  'LowerLegR',
  'FootR',
  'light',
] as const;
export type Part = (typeof PARTS)[number];

export interface Picture {
  at: number;
  /** From the hips to each part (m): its joint, and for what is held its far end; and how it is turned. */
  from: Record<Part, Vector3>;
  turn: Record<Part, Quaternion>;
  /** Where the hips are, along the way it goes, in the world (m). */
  hipAt: number;
  /** How high the hips are (m). */
  hips: number;
}

export interface Led {
  speed?: number;
  mode?: string;
  action?: string;
  lit?: boolean;
}

let now = 1000;
/** What `performance.now` has to say while one of these moves (ms). */
export const clock = () => now;

export async function steadyRig(frame: 'FEMININE' | 'MASCULINE' = 'FEMININE'): Promise<LoadedRig> {
  const theirs = await loadRealRig(frame);
  const file = readFileSync('src/scenes/look-trial/body.bin');
  const Dressed = TrialPlayer as unknown as new (body: unknown, paint: unknown) => TrialPlayer;
  const player = new Dressed(readBody(new Uint8Array(file).buffer), {
    color: new Texture(),
    relief: new Texture(),
  });
  return player.dress({ FEMININE: theirs, MASCULINE: theirs })[frame];
}

export function steady(rig: LoadedRig, dt: number) {
  const view = new CharacterView(
    PLAYER_RIGS.FEMININE,
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
  );
  view.groundAt = () => 0;
  const root = new Object3D();
  root.add(view.root);
  followFights(root, () => view);
  const bones = new Map<string, Object3D>();
  const bone = (n: string) => {
    const own = bones.get(n) ?? view.body.getObjectByName(n)!;
    bones.set(n, own);
    return own;
  };
  const light = new FlashlightHold(createFlashlightModel(8));
  const lens = new Vector3(0, 1, 0);
  let z = 0;
  let speed = 0;
  let t = 0;
  /** The rules' input for so long (it faces -z), and how it is drawn in each picture. */
  const live = (
    seconds: number,
    { speed: to = 0, mode = 'WALK', action = 'NONE', lit = false }: Led,
  ) => {
    const seen: Picture[] = [];
    const pictures = Math.round(seconds / dt);
    for (let i = 0; i < pictures; i++) {
      now += dt * 1000;
      t += dt;
      const rate =
        (to ? DEFAULT_MOVEMENT.groundAcceleration : DEFAULT_MOVEMENT.groundDeceleration) * dt;
      speed += MathUtils.clamp(to - speed, -rate, rate);
      z -= speed * dt;
      root.position.z = z;
      view.update({ mode, speed, vy: 0, action } as never, dt);
      light.bind(view.root.children[0]!);
      light.model.setGlow(lit ? 1 : 0);
      const point = new Vector3(0, 0, z - 17);
      const aim = aimLight(point, lens, { x: 0, z }, 0, false, new Vector3());
      light.update(aim, 0, lit, dt, lens, new Vector3());
      root.updateMatrixWorld(true);
      const at = (n: string) => new Vector3().setFromMatrixPosition(bone(n).matrixWorld);
      const hips = at('Hips');
      const from = {} as Picture['from'];
      const turn = {} as Picture['turn'];
      for (const part of PARTS) {
        const own = part === 'light' ? light.model.root : bone(part);
        from[part] =
          part === 'light'
            ? own.localToWorld(new Vector3(0, FLASHLIGHT_LENGTH, 0)).sub(hips)
            : at(part).sub(hips);
        turn[part] = own.getWorldQuaternion(new Quaternion());
      }
      seen.push({ at: t, from, turn, hipAt: -hips.z, hips: hips.y });
    }
    return seen;
  };
  return { view, live };
}
