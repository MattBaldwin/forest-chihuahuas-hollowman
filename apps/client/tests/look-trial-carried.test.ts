/** What the trial's player holds, carried about (#326), and their shirt in a blow. */
import { readFileSync } from 'node:fs';
import { MathUtils, Object3D, type SkinnedMesh, Texture, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { HOLD_TUNING } from '../src/characters/flashlight-hold';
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
  const stick = new Object3D();
  stick.name = 'held-item';
  bone('HandR').add(stick);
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
        // It lies along the row of knuckles, and its long end is on the thumb's side.
        const way = at('Index2R').sub(at('Pinky2R')).normalize();
        const end = at('Middle2R').addScaledVector(way, STICK);
        const over = end.y - at('UpperArmR').y;
        end.sub(at('Head'));
        seen.push({
          over,
          right: end.x,
          ahead: -end.z,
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

  it.each(RATES)(
    'points ahead and clear of the head, crouched still: %i pictures a second',
    (rate) => {
      const it = stand(1 / rate);
      it.live(1.5, { mode: 'CROUCH' });
      const { steep, right, ahead } = it.live(0.2, { mode: 'CROUCH' }).at(-1)!;
      // (It stood 74 degrees up beside the head, and no further ahead than 46 cm.)
      expect(steep).toBeLessThan(65);
      expect(right).toBeGreaterThan(0.28);
      expect(ahead).toBeGreaterThan(0.55);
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
