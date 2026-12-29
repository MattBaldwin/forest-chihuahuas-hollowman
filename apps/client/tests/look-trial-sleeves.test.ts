import { readFileSync } from 'node:fs';
import { type Bone, type BufferGeometry, Object3D, type SkinnedMesh, Texture } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { HOLD_TUNING } from '../src/characters/flashlight-hold';
import type { LoadedRig } from '../src/characters/rig-loader';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { buildSeveredPiece, findBone } from '../src/combat-fx/severed-parts';
import { readBody } from '../src/scenes/look-trial/body';
import { followFights } from '../src/scenes/look-trial/fighting';
import { standOn } from '../src/scenes/look-trial/footing';
import { coldLight, hollowedRig } from '../src/scenes/look-trial/hollowed-rig';
import { paintedMaterial } from '../src/scenes/look-trial/painted';
import { GRIP, TrialPlayer } from '../src/scenes/look-trial/player';
import { loadRealRig } from './fixtures/real-rig';
import { posed, showing } from '../scripts/look-trial/showing';

const bin = (name: string) =>
  readBody(new Uint8Array(readFileSync(`src/scenes/look-trial/${name}.bin`)).buffer);
const DT = 1 / 30;
const round = (n: number) => Array.from({ length: n }, (_, i) => (i * 2 * Math.PI) / n);
/** Metres to a side of the pictures' points: a hand is some two hundred of them. */
const COARSE = 0.008;
type Who = 'hollowed' | 'player';
type Live = (seconds: number, action?: string, speed?: number, each?: () => void) => void;

const rigs = {} as Record<Who, LoadedRig>;
const shapes = {} as Record<Who, BufferGeometry>;
/** Which corners are skin or a shirt with cloth over it, and which triangles show as sculpted. */
const hidden = {} as Record<Who, boolean[]>;
const shows = {} as Record<Who, Set<number>>;

function stand(who: Who): { view: CharacterView; root: Object3D; live: Live } {
  const rig = rigs[who];
  const view = new CharacterView(
    PLAYER_RIGS.FEMININE,
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
  );
  if (who === 'hollowed') view.useClaws();
  view.groundAt = () => 0;
  const root = new Object3D();
  root.add(view.root);
  followFights(root, () => view);
  const live: Live = (seconds, action = 'NONE', speed = 0, each) => {
    for (let t = 0; t < seconds - 1e-6; t += DT) {
      root.position.z -= speed * DT;
      view.update({ mode: 'GROUND', speed, action } as never, DT);
      root.updateMatrixWorld(true);
      each?.();
    }
  };
  live(1);
  return { view, root, live };
}

const swing = (motion: 'forehand' | 'backhand' | 'overhead', windup: number) => ({
  motion,
  windup,
  active: 0.12,
  recovery: 0.4,
  elapsed: 0,
  id: 1,
  early: false,
  strike: { active: 2, arc: 1.5, sweep: 1 as const, reach: 1.4, hitRadius: 0.2 },
});
const ACTS: Record<string, (it: ReturnType<typeof stand>, look: () => void) => void> = {
  forehand: ({ view, live }, look) => {
    view.startSwing(swing('forehand', 0.4));
    live(0.9, 'LIGHT_ATTACK', 0, look);
  },
  backhand: ({ view, live }, look) => {
    view.startSwing(swing('backhand', 0.2));
    live(0.7, 'LIGHT_ATTACK', 0, look);
  },
  overhead: ({ view, live }, look) => {
    view.startSwing(swing('overhead', 0.5));
    live(1, 'HEAVY_ATTACK', 0, look);
  },
  'hit from ahead': ({ view, live }, look) => {
    view.struck(0, 1, 1);
    live(0.5, 'NONE', 0, look);
  },
  'hit from the side': ({ view, live }, look) => {
    view.struck(1, 0, 1);
    live(0.5, 'NONE', 0, look);
  },
  staggered: ({ view, live }, look) => {
    view.struck(0, 1, 1);
    view.stumble();
    live(0.6, 'STAGGER', 0, look);
  },
  blocking: ({ live }, look) => live(0.6, 'BLOCK', 0, look),
  walking: ({ live }, look) => live(1, 'NONE', 1.4, look),
  running: ({ live }, look) => live(0.8, 'NONE', 4.5, look),
};

/** Each copy of the body over the same vertices: near, far and, for some, further. */
function copies({ userData: { full, far, least } }: BufferGeometry): [number, number][] {
  return (
    [
      [0, full],
      [full, far],
      [full + far, least],
    ] as [number, number][]
  ).filter(([, n]) => n);
}

describe('clothes cover what is under them (#326)', () => {
  const tuning = { ...HOLD_TUNING };
  beforeAll(async () => {
    Object.assign(HOLD_TUNING, GRIP);
    standOn(() => 0);
    const theirs = await loadRealRig('FEMININE');
    const paint = () => ({ color: new Texture(), relief: new Texture() });
    const hollowed = bin('hollowed-standing');
    const body = bin('body');
    shapes.hollowed = hollowed.geometry;
    shapes.player = body.geometry;
    for (const [who, shape] of Object.entries(shapes) as [Who, BufferGeometry][]) {
      const { parts } = shape.userData as { parts: [string, number][] };
      hidden[who] = parts.flatMap(([name, n]) =>
        Array<boolean>(n).fill(/^(skin|hands|tee)$/.test(name)),
      );
      // What shows as it was sculpted may show. The rest is as dark as a place nobody sees.
      const sculpt = {
        at: shape.attributes.position!.array as Float32Array,
        index: shape.index!.array,
      };
      shows[who] = new Set();
      for (const [from, count] of copies(shape))
        for (const pitch of [-0.8, -0.3, 0, 0.3, 0.8])
          for (const yaw of round(16))
            for (const t of showing(sculpt, from, count, yaw, pitch).keys()) shows[who].add(t);
    }
    rigs.hollowed = hollowedRig(theirs, hollowed, paintedMaterial(paint()), coldLight());
    const Dressed = TrialPlayer as unknown as new (body: unknown, paint: unknown) => TrialPlayer;
    rigs.player = new Dressed(body, paint()).dress({
      FEMININE: theirs,
      MASCULINE: theirs,
    }).FEMININE;
  });
  afterAll(() => {
    Object.assign(HOLD_TUNING, tuning);
  });

  it.each(
    (['hollowed', 'player'] as const).flatMap((who) =>
      Object.keys(ACTS).map((act) => [who, act] as const),
    ),
  )('on the %s: %s, near and far', (who, act) => {
    const near = copies(shapes[who]);
    const bare = near.map(() => 0);
    let frame = 0;
    const it = stand(who);
    ACTS[act]!(it, () => {
      if (frame++ % 4) return;
      const now = posed(it.root);
      for (const [copy, [from, count]] of near.entries())
        for (const yaw of round(6)) {
          let points = 0;
          for (const [t, n] of showing(now, from, count, yaw, 0.15, COARSE))
            if (hidden[who][now.index[t * 3]!] && !shows[who].has(t)) points += n;
          bare[copy] = Math.max(bare[copy]!, points * (COARSE * 100) ** 2);
        }
    });
    expect(frame).toBeGreaterThan(10);
    // It was 149 cm2 near and 201 further off on the Hollowed: the front of a raised upper arm.
    expect(bare.filter((cm2) => cm2 > 15)).toEqual([]);
  });

  it.each([
    ['hollowed', 'UpperArm.L'],
    ['hollowed', 'UpperArm.R'],
    ['player', 'UpperArm.L'],
    ['player', 'UpperArm.R'],
  ] as const)('and come off the %s with the limb in them: %s', (who, name) => {
    const { view } = stand(who);
    const bone = findBone(view.body, name)!;
    const piece = buildSeveredPiece(view.body, bone)!;
    const mesh = piece.children.find(
      (c) => (c as SkinnedMesh).geometry.index!.count > 300,
    ) as SkinnedMesh;
    const { array } = mesh.geometry.index!;
    const { userData, index } = shapes[who];
    const { skeleton } = view.body.getObjectByProperty('geometry', shapes[who]) as SkinnedMesh;
    // Every corner of the limb, as the whole sculpt has it: none is left behind.
    const below = new Set<number>();
    bone.traverse((b) => below.add(skeleton.bones.indexOf(b as Bone)));
    const { skinIndex, skinWeight } = shapes[who].attributes;
    const on = (v: number) => {
      const w = [0, 1, 2, 3].map((k) => skinWeight!.getComponent(v, k));
      return below.has(skinIndex!.getComponent(v, w.indexOf(Math.max(...w))));
    };
    const { full, under } = userData as { full: number; under: Uint16Array };
    const whole = [...index!.array.slice(0, full), ...under];
    let limb = 0;
    for (let k = 0; k < whole.length; k += 3) if (whole.slice(k, k + 3).every(on)) limb += 3;
    expect(under.length).toBeGreaterThan(0);
    expect(array.length).toBe(limb);
  });
});
