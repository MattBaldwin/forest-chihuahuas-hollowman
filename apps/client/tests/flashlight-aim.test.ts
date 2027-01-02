import { readFileSync } from 'node:fs';
import { forwardFromYaw } from '@fch/sim';
import { Object3D, Texture, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { aimLight, lightAhead } from '../src/characters/flashlight-aim';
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
  yaw = 0,
  /** Where the lens is from the player, in every frame. */
  held: Vector3[] = [],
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
  view.root.rotation.y = yaw;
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
      const to = point.clone(); // (it moves that to where the light lands)
      aimLight(to, lens, { x: 0, y: 0, z: 0 }, yaw, input.action === 'DEFEATED', aim);
      hold.update(aim, yaw, true, DT, lens, beam);
      held.push(lens.clone());
      const seen = beam.clone();
      if (hold.shines === 0) out.add(seen);
      return seen;
    }),
  );
}
/** Beams nobody saw: struck down, the light had gone out by then. */
const out = new WeakSet<Vector3>();
const degrees = (a: Vector3, b: Vector3) => (a.angleTo(b) * 180) / Math.PI;
/** The most it goes there and back within two frames: what flashes (a turn, however quick, does not). */
const flashes = (beam: Vector3[]) =>
  Math.max(
    ...beam.slice(2).map((b, i) => {
      const [first, middle] = [beam[i]!, beam[i + 1]!];
      if (out.has(first)) return 0;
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
    const aim = aimLight(
      new Vector3(0, 0, -7),
      lens,
      { x: 0, y: 0, z: 0 },
      0,
      false,
      new Vector3(),
    );
    expect(degrees(aim, new Vector3(0, -1, -6.5))).toBeLessThan(0.01);
  });

  it('lands between the player and the camera when the body faces it, and nowhere further (#413)', () => {
    const [at, eye] = [
      { x: 2, y: 1, z: 3 },
      { x: 2, y: 4, z: 7.5 },
    ]; // the camera looks along -z
    let before: Vector3 | null = null;
    for (let deg = 0; deg <= 360; deg += 2) {
      const yaw = (deg * Math.PI) / 180;
      const way = forwardFromYaw(yaw);
      const lens = new Vector3(at.x + way.x * 0.4, 2, at.z + way.z * 0.4);
      const [plain, seen] = [new Vector3(2, 1.45, -9), new Vector3(2, 1.45, -9)];
      aimLight(plain, lens, at, yaw, false, new Vector3());
      const aim = aimLight(seen, lens, at, yaw, false, new Vector3(), eye);
      const far = (p: Vector3) => Math.hypot(p.x - at.x, p.z - at.z);
      expect(far(seen), `${deg}°`).toBeLessThanOrEqual(far(plain) + 1e-9); // promises no reach
      expect(degrees(new Vector3(aim.x, 0, aim.z), new Vector3(way.x, 0, way.z))).toBeLessThan(
        0.01,
      );
      if (Math.cos(yaw) >= 0) expect(seen.distanceTo(plain), `${deg}°`).toBeLessThan(1e-9);
      if (before) expect(degrees(before, aim), `${deg}°`).toBeLessThan(4); // as he turns, no jump
      before = aim.clone();
      if (deg === 180) {
        expect(seen.y).toBeCloseTo(at.y);
        expect(far(seen)).toBeGreaterThan(1); // before the feet, not on them
        expect(far(seen)).toBeLessThan(eye.z - at.z - 1);
      }
    }
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7].map((i) => i * 45))(
    'goes the way the rules have the body face, at %d° to the view, and the arm is in front (#413)',
    (deg) => {
      const yaw = (deg * Math.PI) / 180;
      const way = forwardFromYaw(yaw);
      const goes = new Vector3(way.x, 0, way.z);
      for (const body of ['the look trial’s', 'the game’s'] as const)
        for (const input of [
          {},
          { speed: 3.6 },
          { mode: 'CROUCH' },
          { mode: 'SPRINT', speed: 6 },
        ]) {
          const seen: Vector3[] = [];
          const point = new Vector3(0.7, 0.45, -7); // the camera looks along -z throughout
          const [, beam] = play(
            body,
            'R',
            point,
            [
              [1, input],
              [1, input],
            ],
            yaw,
            seen,
          );
          for (const b of beam!) expect(degrees(b.clone().setY(0), goes)).toBeLessThan(1);
          for (const hand of seen.slice(60)) expect(hand.dot(goes), body).toBeGreaterThan(0);
        }
    },
  );

  describe('brought down before the player', () => {
    const at = { x: 2, y: 0.1, z: -8 };
    /** The direction of the light for a camera at `eye` with this on its line of sight. */
    const lit = (eye: Vector3, point: Vector3, pitch: number) => {
      lightAhead(point, eye, at, pitch);
      return aimLight(point, new Vector3(1.7, 0.9, -8.5), at, 0, false, new Vector3());
    };
    const up = (aim: Vector3) => (Math.asin(aim.y) * 180) / Math.PI;

    it('from the fight’s camera, high and to the side, it lights the ground ahead', () => {
      // As measured in the game: it pointed 17 degrees up, and 19 to the side.
      const aim = lit(new Vector3(4.15, 4.34, -3.84), new Vector3(4.15, 3.05, -15.9), 0);
      expect(Math.abs(up(aim))).toBeLessThan(3);
      expect(degrees(aim.setY(0).normalize(), new Vector3(0, 0, -1))).toBeLessThan(9);
    });

    it('does so whichever way the camera looks', () => {
      for (const turn of [0, 1, 2, 3, 4, 5, 6]) {
        const spin = (v: Vector3) =>
          v.applyAxisAngle(new Vector3(0, 1, 0), turn).add(new Vector3(at.x, at.y, at.z));
        const point = spin(new Vector3(2.2, 3, -7));
        lightAhead(point, spin(new Vector3(2.2, 4, 4)), at, 0);
        expect(point.y - at.y).toBeCloseTo(0.45);
      }
    });

    it('rises when the player looks up, evenly', () => {
      const seen: number[] = [];
      for (let pitch = -20; pitch <= 35; pitch++) {
        const rad = (pitch * Math.PI) / 180;
        const point = new Vector3(2.3, 1.6 + 11 * Math.tan(rad) + 1.4, -15);
        seen.push(up(lit(new Vector3(2.3, 3, -4), point, rad)));
      }
      const steps = seen.slice(1).map((v, i) => v - seen[i]!);
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(-1e-6);
      expect(Math.max(...steps)).toBeLessThan(2.5);
      expect(seen.at(-1)).toBeGreaterThan(12);
    });

    it('stays on the ground in a fight, whose camera does not tilt up with the look', () => {
      const [eye, seen] = [new Vector3(4.15, 4.34, -3.84), new Vector3(4.15, 3.05, -15.9)];
      for (const pitch of [0, 0.2, 0.4, 0.6])
        expect(Math.abs(up(lit(eye, seen.clone(), pitch))), `looking up ${pitch}`).toBeLessThan(4);
    });

    it('leaves a point that is already low before the player where it is', () => {
      const point = new Vector3(2.4, 0.3, -12);
      lightAhead(point, { x: 2.4, y: 1.6, z: -4 }, at, 0);
      expect(point.toArray()).toEqual([2.4, 0.3, -12]);
    });
  });
});
