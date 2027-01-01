import { readFileSync } from 'node:fs';
import { MathUtils, Object3D, Texture, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { HOLD_TUNING } from '../src/characters/flashlight-hold';
import type { LoadedRig } from '../src/characters/rig-loader';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { readBody } from '../src/scenes/look-trial/body';
import { followFights } from '../src/scenes/look-trial/fighting';
import { standOn } from '../src/scenes/look-trial/footing';
import { coldLight, hollowedRig } from '../src/scenes/look-trial/hollowed-rig';
import { paintedMaterial } from '../src/scenes/look-trial/painted';
import { GRIP, TrialPlayer } from '../src/scenes/look-trial/player';
import { loadRealRig } from './fixtures/real-rig';

const bin = (name: string) =>
  readBody(new Uint8Array(readFileSync(`src/scenes/look-trial/${name}.bin`)).buffer);
/** How steep the ground is: level, as at the basket (#326), and a bank as steep as the forest has them. */
let slope = 0;
const bank = (x: number, z: number) => 3 + slope * (x - 0.4 * z);
/** The rates every movement has to hold at: a phone in its slow state is down to 20 (pictures a second). */
const RATES = [60, 30, 20, 10];
let DT = 1 / 30;

const light = coldLight();
const rigs = {} as Record<'player' | 'hollowed', LoadedRig>;
let theirs: LoadedRig;
let now = 1000;

/** One of the new bodies in the game's own hands. */
function stand(who: LoadedRig, x = 0, z = 0) {
  const view = new CharacterView(
    PLAYER_RIGS.FEMININE,
    who.source,
    who.clips,
    undefined,
    who.combatClips,
  );
  view.groundAt = bank;
  // (A `PlayerView` holds it in a root of its own.)
  const root = new Object3D();
  root.add(view.root);
  followFights(root, () => view);
  // As far over the ground as the rules may have it.
  root.position.set(x, bank(x, z) + 0.15, z);
  return {
    view,
    live(seconds: number, input: { speed?: number; action?: string; heading?: number }, dt = DT) {
      for (let t = 0; t < seconds - 1e-6; t += dt) {
        now += dt * 1000;
        if (input.speed) root.position.z -= input.speed * dt;
        view.update({ mode: 'GROUND', speed: 0, action: 'NONE', ...input } as never, dt);
        root.updateMatrixWorld(true);
      }
    },
  };
}

/*
 * Struck by day where they stood, a player had one leg off the ground for half a second (#326): the step after
 * the blow kept to the height it began at, on a bank, and the new body put a step of its own on top of it.
 */
describe.each(RATES)('a light blow on one who stands (#310), at %i pictures a second', (rate) => {
  const tuning = { ...HOLD_TUNING };
  beforeAll(async () => {
    DT = 1 / rate;
    Object.assign(HOLD_TUNING, GRIP);
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    standOn(bank);
    theirs = await loadRealRig('FEMININE');
    const paint = () => ({ color: new Texture(), relief: new Texture() });
    rigs.hollowed = hollowedRig(theirs, bin('hollowed-standing'), paintedMaterial(paint()), light);
    const Dressed = TrialPlayer as unknown as new (body: unknown, paint: unknown) => TrialPlayer;
    const player = new Dressed(bin('body'), paint());
    rigs.player = player.dress({ FEMININE: theirs, MASCULINE: theirs }).FEMININE;
  });
  afterAll(() => {
    Object.assign(HOLD_TUNING, tuning);
    standOn(null);
    vi.restoreAllMocks();
  });

  it.each([0, 0.08, 0.25].flatMap((s) => [0, 90, 180, 270].map((from) => [s, from] as const)))(
    'is a short step, not a leg in the air: slope %d, from %i degrees',
    (steep, from) => {
      slope = steep;
      const { view, live } = stand(rigs.player);
      live(1.5, {});
      const at = (n: string) => view.body.getObjectByName(n)!.getWorldPosition(new Vector3());
      const high = (n: string) => at(n).y - bank(at(n).x, at(n).z);
      const rest = ['FootL', 'FootR'].map(high);
      const away = MathUtils.degToRad(from);
      view.struck(Math.sin(away), -Math.cos(away), 0.6, 0.4);
      const up = [0, 0];
      const highest = [0, 0];
      for (let t = 0; t < 1; t += DT) {
        live(DT, {});
        ['FootL', 'FootR'].forEach((n, i) => {
          const over = high(n) - rest[i]!;
          highest[i] = Math.max(highest[i]!, over);
          if (over > 0.03) up[i]! += DT;
        });
      }
      for (const h of highest) expect(h, 'off the ground (m)').toBeLessThan(0.125);
      for (const u of up) expect(u, 'in the air (s)').toBeLessThan(0.36);
    },
  );
});
