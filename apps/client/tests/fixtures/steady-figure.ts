/**
 * The trial's player as the game draws it (#326): the whole `CharacterView` with a stick in the right
 * hand and the flashlight in the left, led by the rules' own speeds, and how every part of it lies to
 * its hips in each picture.
 */
import { readFileSync } from 'node:fs';
import { loadGameContent, MovesetType, movesetMove } from '@fch/content';
import { DEFAULT_MOVEMENT } from '@fch/sim';
import {
  BoxGeometry,
  MathUtils,
  Mesh,
  Object3D,
  Quaternion,
  type SkinnedMesh,
  Texture,
  Vector3,
} from 'three';
import type { SwingDrive } from '../../src/characters/swing-layer';
import { CharacterView } from '../../src/characters/character-view';
import { aimLight } from '../../src/characters/flashlight-aim';
import { FlashlightHold } from '../../src/characters/flashlight-hold';
import { gripFrame } from '../../src/characters/grip';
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

/** How far a stick reaches past the fist, and how thick it is to its middle (m). */
export const STICK = { long: 0.61, thick: 0.02 };
/** How thick a leg is to its middle in the trousers (m): thigh, knee, and over the boot. */
const LEG = [0.085, 0.065, 0.05] as const;

/** Every joint that shows, and what the two hands hold. */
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
  'stick',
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
  /** How far the stick is clear of the nearer leg (m); under 0 it is in it. */
  clear: number;
}

export interface Led {
  speed?: number;
  mode?: string;
  action?: string;
  lit?: boolean;
  /** A blow of its own, as the rules have it. */
  swing?: SwingDrive | null;
}

const movesets = loadGameContent().all(MovesetType);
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

/** Nearest to each other, two lines between their ends (m). */
function apart(a: Vector3, b: Vector3, c: Vector3, d: Vector3, thick: (k: number) => number) {
  let least = Infinity;
  const [p, q] = [new Vector3(), new Vector3()];
  for (let i = 0; i <= 24; i++) {
    p.lerpVectors(a, b, i / 24);
    for (let j = 0; j <= 24; j++)
      least = Math.min(least, p.distanceTo(q.lerpVectors(c, d, j / 24)) - thick(j / 24));
  }
  return least;
}

export function steady(rig: LoadedRig, dt: number, enemy: { x: number; z: number } | null = null) {
  const view = new CharacterView(
    PLAYER_RIGS.FEMININE,
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
    rig.swings,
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
  // Held as `HeldItem` holds it.
  const stick = new Object3D();
  stick.name = 'held-item';
  const grip = gripFrame(view.body)!;
  stick.position.copy(grip.point);
  stick.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), grip.axis);
  stick.add(new Mesh(new BoxGeometry(0.03, STICK.long, 0.03).translate(0, STICK.long / 2, 0)));
  bone('HandR').add(stick);
  root.updateMatrixWorld(true);
  stick.scale.setScalar(1 / bone('HandR').getWorldScale(new Vector3()).x);
  view.setWeaponLength(STICK.long);
  const light = new FlashlightHold(createFlashlightModel(8));
  const lens = new Vector3(0, 1, 0);
  let z = 0;
  let first = 1;
  let speed = 0;
  let t = 0;
  if (enemy) view.bodiesNear = () => [{ x: enemy.x, z: z + enemy.z }];

  /** The rules' input for so long (it faces -z), and how it is drawn in each picture. */
  const live = (
    seconds: number,
    { speed: to = 0, mode = 'WALK', action = 'NONE', lit = false, swing = null }: Led,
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
      view.update({ mode, speed, vy: 0, action, swing } as never, dt);
      light.bind(view.root.children[0]!, 'L');
      light.model.setGlow(lit ? 1 : 0);
      const point = new Vector3(0, 0, z - 17);
      const aim = aimLight(point, lens, { x: 0, y: 0, z }, 0, false, new Vector3());
      light.update(aim, 0, lit, dt, lens, new Vector3(), view.freesLightArm);
      root.updateMatrixWorld(true);
      const at = (n: string) => new Vector3().setFromMatrixPosition(bone(n).matrixWorld);
      const hips = at('Hips');
      const end = new Vector3(0, STICK.long, 0).applyMatrix4(stick.matrixWorld);
      const from = {} as Picture['from'];
      const turn = {} as Picture['turn'];
      for (const part of PARTS) {
        const own = part === 'stick' ? stick : part === 'light' ? light.model.root : bone(part);
        from[part] =
          part === 'stick'
            ? end.clone().sub(hips)
            : part === 'light'
              ? own.localToWorld(new Vector3(0, FLASHLIGHT_LENGTH, 0)).sub(hips)
              : at(part).sub(hips);
        turn[part] = own.getWorldQuaternion(new Quaternion());
      }
      const fist = new Vector3().setFromMatrixPosition(stick.matrixWorld);
      const clear = Math.min(
        ...(['L', 'R'] as const).flatMap((side) => {
          const [hip, knee, ankle] = ['UpperLeg', 'LowerLeg', 'Foot'].map((n) => at(n + side)) as [
            Vector3,
            Vector3,
            Vector3,
          ];
          return [
            apart(fist, end, hip, knee, (k) => MathUtils.lerp(LEG[0], LEG[1], k)),
            apart(fist, end, knee, ankle, (k) => MathUtils.lerp(LEG[1], LEG[2], k)),
          ];
        }),
      );
      seen.push({ at: t, from, turn, hipAt: -hips.z, hips: hips.y, clear: clear - STICK.thick });
    }
    return seen;
  };
  /** A blow of its own at whoever stands so far ahead (m; null: nobody), from its first picture to its last. */
  const strike = (moveset: string, distance: number | null, led: Led, step = 0) => {
    const m = movesetMove(
      movesets.find((own) => own.id === moveset)!,
      'LIGHT',
      step,
    );
    const [windup, active, recovery] = [m.windupMs / 1000, m.activeMs / 1000, m.recoveryMs / 1000];
    view.swingAim = () => (distance === null ? null : { distance, bearing: 0, after: 0 });
    const seen: Picture[] = [];
    let landed = distance === null;
    for (let at = 0; at < windup + active + recovery; at += dt) {
      if (at >= 0.05 && at < 0.05 + dt) view.confirmSwing();
      if (!landed && at >= windup + 0.05) view.expectHit();
      const swing = {
        ...{ motion: m.motion, windup, active, recovery, elapsed: at, id: first, early: false },
        strike: { active: 2, arc: 1.57, sweep: -1, reach: 1.4, hitRadius: 0.2 },
      } as SwingDrive;
      seen.push(...live(dt, { ...led, action: 'LIGHT_ATTACK', swing }));
      if (!landed && at >= windup + 0.05 && !view.striking) {
        landed = true;
        view.landSwing();
        view.hitStop(60);
      }
    }
    first++;
    return seen;
  };
  return { view, live, strike };
}

export type Body = SkinnedMesh;
