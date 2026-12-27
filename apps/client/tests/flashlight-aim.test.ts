import { readFileSync } from 'node:fs';
import { Object3D, Texture, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { aimLight } from '../src/characters/flashlight-aim';
import { FlashlightHold } from '../src/characters/flashlight-hold';
import type { LoadedRig } from '../src/characters/rig-loader';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { createFlashlightModel } from '../src/engine/lighting/flashlight-model';
import { readBody } from '../src/scenes/look-trial/body';
import { followFights } from '../src/scenes/look-trial/fighting';
import { standOn } from '../src/scenes/look-trial/footing';
import { TrialPlayer } from '../src/scenes/look-trial/player';
import { loadRealRig } from './fixtures/real-rig';

const DT = 1 / 60;
// (The left hand comes with the weapons, #310: until then the hold knows one side only.)
const bind = FlashlightHold.prototype.bind as (body: Object3D, side?: 'L' | 'R') => void;
let now = 1000;
const bodies = {} as Record<'the look trial’s' | 'the game’s', LoadedRig>;

/** Plays `parts` (seconds, what the body does) with the light held; its direction in every frame. */
function play(
  body: keyof typeof bodies,
  side: 'L' | 'R',
  point: Vector3,
  parts: readonly (readonly [number, Record<string, unknown>])[],
): Vector3[][] {
  const rig = bodies[body];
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
  const hold = new FlashlightHold(createFlashlightModel(8));
  const [lens, beam, aim] = [new Vector3(), new Vector3(), new Vector3()];
  return parts.map(([seconds, input]) =>
    Array.from({ length: Math.round(seconds / DT) }, () => {
      now += DT * 1000;
      view.update({ mode: 'GROUND', speed: 0, action: 'NONE', ...input } as never, DT);
      root.updateMatrixWorld(true);
      bind.call(hold, view.root, side);
      aimLight(point, lens, { x: 0, z: 0 }, 0, input.action === 'DEFEATED', aim);
      hold.update(aim, 0, true, DT, lens, beam);
      return beam.clone();
    }),
  );
}
const degrees = (a: Vector3, b: Vector3) => (a.angleTo(b) * 180) / Math.PI;
/** The most it goes there and back within two frames: what flashes (a turn, however quick, does not). */
const flashes = (beam: Vector3[]) =>
  Math.max(
    ...beam.slice(2).map((b, i) => {
      const [first, middle] = [beam[i]!, beam[i + 1]!];
      return Math.min(degrees(first, middle), degrees(middle, b)) - degrees(first, b) / 2;
    }),
  );
const most = (beam: Vector3[]) => Math.max(...beam.slice(1).map((b, i) => degrees(beam[i]!, b)));

describe('where the local flashlight points', () => {
  beforeAll(async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    standOn(() => 0);
    const game = await loadRealRig('FEMININE');
    const Dressed = TrialPlayer as unknown as new (body: unknown, paint: unknown) => TrialPlayer;
    const file = readFileSync('src/scenes/look-trial/body.bin');
    const paint = { color: new Texture(), relief: new Texture() };
    const player = new Dressed(readBody(new Uint8Array(file).buffer), paint);
    bodies['the game’s'] = game;
    bodies['the look trial’s'] = player.dress({ FEMININE: game, MASCULINE: game }).FEMININE;
  });
  afterAll(() => {
    standOn(null);
    vi.restoreAllMocks();
  });

  const down = { action: 'DEFEATED' };
  // From looking straight at the feet to far ahead.
  const POINTS = [0, 0.3, 0.7, 0.9, 1.1, 1.5, 3, 7];

  describe.each(['the look trial’s', 'the game’s'] as const)('%s body', (body) => {
    it.each(['L', 'R'] as const)('lying (%s hand): still, wherever the camera looks', (side) => {
      for (const ahead of POINTS) {
        const point = new Vector3(0.05, 0.2, -ahead);
        const [, , lying] = play(body, side, point, [
          [1, {}],
          [2, down],
          [2, down],
        ]);
        expect(most(lying!), `${ahead} m ahead`).toBeLessThan(0.5);
      }
    });

    it.each(['L', 'R'] as const)(
      'never flashes falling, getting up or moving (%s hand)',
      (side) => {
        for (const ahead of POINTS) {
          const point = new Vector3(0.05, 0.2, -ahead);
          const parts = play(body, side, point, [
            [1, {}],
            [1, { mode: 'CROUCH' }],
            [0.6, { action: 'LIGHT_ATTACK' }],
            [0.6, { action: 'BLOCK' }],
            [0.5, { speed: 2 }],
            [2, down],
            [2, {}],
            [1, { speed: 4 }],
          ]);
          for (const [i, beam] of parts.entries())
            expect(flashes(beam), `${ahead} m ahead, part ${i}`).toBeLessThan(1.5);
        }
      },
    );
  });

  it('is aimed at the point itself when that is out of reach', () => {
    const lens = new Vector3(0.3, 1, -0.5);
    const aim = aimLight(new Vector3(0, 0, -7), lens, { x: 0, z: 0 }, 0, false, new Vector3());
    expect(degrees(aim, new Vector3(-0.3, -1, -6.5))).toBeLessThan(0.01);
  });
});
