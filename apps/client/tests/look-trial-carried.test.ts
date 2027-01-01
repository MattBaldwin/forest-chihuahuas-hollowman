/** What the trial's player holds, carried about (#326), and their shirt in a blow. */
import { readFileSync } from 'node:fs';
import { BoxGeometry, MathUtils, Mesh, Object3D, type SkinnedMesh, Texture, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { HOLD_TUNING } from '../src/characters/flashlight-hold';
import { gripFrame } from '../src/characters/grip';
import type { LoadedRig } from '../src/characters/rig-loader';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { readBody } from '../src/scenes/look-trial/body';
import { followFights } from '../src/scenes/look-trial/fighting';
import { standOn } from '../src/scenes/look-trial/footing';
import { GRIP, TrialPlayer } from '../src/scenes/look-trial/player';
import { loadRealRig } from './fixtures/real-rig';
import { seatThroughShirt } from './fixtures/seat-through-shirt';

const RATES = [60, 30, 20, 10];
/** How far a stick reaches past the fist (m). */
const STICK = 0.61;

let rig: LoadedRig;
let now = 1000;

interface Held {
  /** The stick's end from the middle of the head: to the right and ahead (m). */
  right: number;
  ahead: number;
  /** How far its end is above the shoulder (m). */
  over: number;
  /** How steeply it points up (degrees; down is less than 0). */
  steep: number;
  /** How high its end is (m), and the higher of the hands over the hips. */
  high: number;
  hands: number;
  /** How far out the further hand is from its own shoulder (m). */
  out: number;
}

function stand(dt: number) {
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
  const bone = (n: string) => view.body.getObjectByName(n)!;
  // Held as `HeldItem` holds it.
  const stick = new Object3D();
  stick.name = 'held-item';
  const grip = gripFrame(view.body)!;
  stick.position.copy(grip.point);
  stick.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), grip.axis);
  stick.add(new Mesh(new BoxGeometry(0.03, STICK, 0.03).translate(0, STICK / 2, 0)));
  bone('HandR').add(stick);
  root.updateMatrixWorld(true);
  stick.scale.setScalar(1 / bone('HandR').getWorldScale(new Vector3()).x);
  return {
    view,
    /** The rules' input for so long, and where the stick is in each picture. It faces -z. */
    live(seconds: number, input: { speed?: number; mode?: string; action?: string }): Held[] {
      const seen: Held[] = [];
      for (let t = 0; t < seconds - 1e-6; t += dt) {
        now += dt * 1000;
        root.position.z -= (input.speed ?? 0) * dt;
        view.update({ mode: 'GROUND', speed: 0, action: 'NONE', ...input } as never, dt);
        root.updateMatrixWorld(true);
        const at = (n: string) => new Vector3().setFromMatrixPosition(bone(n).matrixWorld);
        const way = new Vector3().setFromMatrixColumn(stick.matrixWorld, 1).normalize();
        const end = new Vector3(0, STICK, 0).applyMatrix4(stick.matrixWorld);
        const over = end.y - at('UpperArmR').y;
        const high = end.y;
        const [l, r] = [at('HandL'), at('HandR')];
        const hands = Math.max(l.y, r.y) - at('Hips').y;
        const out = Math.max(r.x - at('UpperArmR').x, at('UpperArmL').x - l.x);
        end.sub(at('Head'));
        seen.push({
          over,
          right: end.x,
          ahead: -end.z,
          high,
          hands,
          out,
          steep: MathUtils.radToDeg(Math.asin(way.y)),
        });
      }
      return seen;
    },
  };
}

describe('what the player holds (#326)', () => {
  const tuning = { ...HOLD_TUNING };
  beforeAll(async () => {
    Object.assign(HOLD_TUNING, GRIP);
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    standOn(() => 0);
    const theirs = await loadRealRig('FEMININE');
    const file = readFileSync('src/scenes/look-trial/body.bin');
    const Dressed = TrialPlayer as unknown as new (body: unknown, paint: unknown) => TrialPlayer;
    const player = new Dressed(readBody(new Uint8Array(file).buffer), {
      color: new Texture(),
      relief: new Texture(),
    });
    rig = player.dress({ FEMININE: theirs, MASCULINE: theirs }).FEMININE;
  });
  afterAll(() => {
    Object.assign(HOLD_TUNING, tuning);
    standOn(null);
    vi.restoreAllMocks();
  });

  it.each(RATES.flatMap((rate) => [1.5, 3.6, 5.6].map((speed) => ({ rate, speed }))))(
    'is carried low, with a small swing: at $speed m/s, $rate pictures a second',
    ({ rate, speed }) => {
      const it = stand(1 / rate);
      it.live(1.5, { speed });
      const seen = it.live(2, { speed });
      const steep = seen.map((s) => s.steep);
      // (At a jog it went from 17 to 85 degrees up and back in every stride, beside the head.)
      expect(Math.max(...steep)).toBeLessThan(speed > 4 ? 45 : 35);
      expect(Math.max(...steep) - Math.min(...steep)).toBeLessThan(28);
      const over = Math.max(...seen.map((s) => s.over));
      expect(over, 'its end over the shoulder').toBeLessThan(speed > 4 ? 0 : -0.15);
    },
  );

  it.each(
    RATES.flatMap((rate) =>
      [1.5, 3.6, 5.6].flatMap((speed) =>
        ['NORMAL', 'CROUCH'].map((mode) => ({ rate, speed, mode })),
      ),
    ).filter(({ speed, mode }) => mode === 'NORMAL' || speed === 1.5),
  )(
    'settles down at a stop, and never tips up: $mode at $speed m/s, $rate pictures a second',
    ({ rate, speed, mode }) => {
      for (const at of [0, 0.1, 0.2, 0.3, 0.4]) {
        const it = stand(1 / rate);
        it.live(1.5, { speed, mode });
        const gait = it.live(2 + at, { speed, mode });
        const seen = gait.slice(-1);
        // The rules brake for about a fifth of a second.
        for (let v = speed; v > 0.01; v -= speed / 0.22 / rate)
          seen.push(...it.live(1 / rate, { speed: v, mode }));
        seen.push(...it.live(1.5, { mode }));
        const high = seen.map((s) => s.over);
        // (At the end of a walk it came up 13 to 19 cm beside the head, and then dropped.)
        expect(Math.max(...high), `let go ${at} s on`).toBeLessThan(
          Math.max(...gait.map((s) => s.over)) + 0.05,
        );
        // (A turn is one that goes on for more than 3 cm.)
        let [turns, goes, end] = [0, 0, high[0]!];
        for (const y of high) {
          const way = Math.sign(y - end);
          if (way === goes || Math.abs(y - end) > 0.03) {
            if (goes && way !== goes) turns++;
            if (way) [goes, end] = [way, y];
          }
        }
        expect(turns, `let go ${at} s on`).toBeLessThanOrEqual(1);
      }
    },
  );

  it.each(RATES)(
    'points ahead over the knee, below the shoulder, crouched still: %i pictures a second',
    (rate) => {
      const it = stand(1 / rate);
      it.live(1.5, { mode: 'CROUCH' });
      const { over, right, ahead } = it.live(0.2, { mode: 'CROUCH' }).at(-1)!;
      // (It stood upright beside the head of somebody who hides.)
      expect(over).toBeLessThan(-0.1);
      expect(right).toBeGreaterThan(0.15);
      expect(ahead).toBeGreaterThan(0.55);
    },
  );

  it.each(RATES.flatMap((rate) => [0, 1.5].map((speed) => ({ rate, speed }))))(
    'stays down, and the hands with it, as they stand up from a crouch: into $speed m/s, $rate pictures a second',
    ({ rate, speed }) => {
      const it = stand(1 / rate);
      it.live(1.5, { mode: 'CROUCH' });
      const was = it.live(0.2, { mode: 'CROUCH' }).at(-1)!;
      const seen = it.live(1.2, { speed });
      // (For seven pictures both arms spread, and the stick went up to the shoulder.)
      // (Walking off, as far as a walk has it.)
      const ends = speed ? it.live(2, { speed }) : seen.slice(-1);
      const high = Math.max(was.high, ...ends.map((s) => s.high));
      expect(Math.max(...seen.map((s) => s.high))).toBeLessThan(high + (speed ? 0.02 : 0.1));
      expect(Math.min(...seen.map((s) => s.high)), 'its end in the ground').toBeGreaterThan(-0.03);
      expect(Math.max(...seen.map((s) => s.hands))).toBeLessThan(was.hands);
      if (!speed) expect(Math.max(...seen.slice(rate / 10).map((s) => s.hands))).toBeLessThan(0.12);
      expect(Math.max(...seen.map((s) => s.out))).toBeLessThan(0.2);
    },
  );

  it('keeps the seat under the shirt in a blow', () => {
    for (const action of ['LIGHT_ATTACK', 'HEAVY_ATTACK']) {
      const it = stand(1 / 60);
      it.live(1, {});
      let body!: SkinnedMesh;
      it.view.body.traverse((o) => {
        if ((o as SkinnedMesh).isSkinnedMesh && (o as SkinnedMesh).geometry.userData.parts)
          body = o as SkinnedMesh;
      });
      let most = 0;
      for (let i = 0; i < 60; i++) {
        it.live(1 / 60, { action });
        most = Math.max(most, seatThroughShirt(body));
      }
      // (Square centimetres. The trousers came through over the bent hip: 28 in a light blow, 19 in a heavy.)
      expect(most, action).toBeLessThan(4);
    }
  });
});
