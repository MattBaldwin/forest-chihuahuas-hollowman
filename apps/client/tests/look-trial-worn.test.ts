import { readFileSync } from 'node:fs';
import { type Material, Matrix4, Object3D, type SkinnedMesh, Texture, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ItemType } from '@fch/content';
import { CharacterView } from '../src/characters/character-view';
import { HOLD_TUNING } from '../src/characters/flashlight-hold';
import type { LoadedRig } from '../src/characters/rig-loader';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { wornModels } from '../src/characters/worn-models';
import { buildSeveredPiece, findBone } from '../src/combat-fx/severed-parts';
import { readBody } from '../src/scenes/look-trial/body';
import { followFights } from '../src/scenes/look-trial/fighting';
import { standOn } from '../src/scenes/look-trial/footing';
import { GRIP, TrialPlayer } from '../src/scenes/look-trial/player';
import { Wardrobe } from '../src/scenes/look-trial/worn';
import { loadRealRig } from './fixtures/real-rig';

vi.mock('../src/scenes/look-trial/painted', async (original) => ({
  ...(await original<object>()),
  loadPaint: () => Promise.resolve({ color: new Texture(), relief: new Texture() }),
}));

const bytes = (name: string) =>
  new Uint8Array(readFileSync(`src/scenes/look-trial/${name}.bin`)).buffer;
const GLOVES = 'models/items/work-gloves';
const tuning = { ...HOLD_TUNING };
let rig: LoadedRig;

function stand() {
  const view = new CharacterView(PLAYER_RIGS.FEMININE, rig.source, rig.clips);
  view.groundAt = () => 0;
  const root = new Object3D();
  root.add(view.root);
  followFights(root, () => view);
  for (let i = 0; i < 10; i++) {
    view.update({ mode: 'GROUND', speed: 0, action: 'NONE' } as never, 1 / 30);
    root.updateMatrixWorld(true);
  }
  const skin = view.body.getObjectByName('TrialPlayer') as SkinnedMesh;
  const worn = () => view.body.getObjectByName(`worn:${GLOVES}`) as SkinnedMesh | undefined;
  return { view, root, skin, worn };
}

/** Has it wear `names`, and waits for what must be fetched. */
async function wear(wardrobe: Wardrobe, model: Object3D, names: string[], prepare = () => {}) {
  wardrobe.wear(model, names, prepare);
  for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done));
  wardrobe.wear(model, names, prepare);
}

describe('what the sculpted player wears (#155)', () => {
  beforeAll(async () => {
    Object.assign(HOLD_TUNING, GRIP);
    standOn(() => 0);
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(bytes('gloves')) }),
    );
    const theirs = await loadRealRig('FEMININE');
    const Dressed = TrialPlayer as unknown as new (body: unknown, paint: unknown) => TrialPlayer;
    const player = new Dressed(readBody(bytes('body')), {
      color: new Texture(),
      relief: new Texture(),
    });
    rig = player.dress({ FEMININE: theirs, MASCULINE: theirs }).FEMININE;
  });
  afterAll(() => {
    Object.assign(HOLD_TUNING, tuning);
    standOn(null);
    vi.unstubAllGlobals();
  });

  it('is told by slot and by the model its item names, not by what the hands hold', () => {
    const content = {
      get: (type: unknown, id: string) =>
        type === ItemType && id !== 'item.unknown' ? { asset: `models/${id}` } : undefined,
    } as never;
    expect(wornModels(content, undefined)).toEqual([]);
    expect(
      wornModels(content, {
        HANDS: 'item.a',
        MAIN_HAND: 'item.b',
        OFF_HAND: 'item.c',
        FEET: 'item.unknown',
      }),
    ).toEqual(['models/item.a']);
  });

  it('counts its joints as the body does, for they share one skeleton', () => {
    expect(readBody(bytes('gloves')).joints).toEqual(readBody(bytes('body')).joints);
  });

  it('goes on and comes off, on the bones of the body and with the look of the scene', async () => {
    const wardrobe = new Wardrobe();
    const { view, skin, worn } = stand();
    const whole = skin.geometry;
    const prepare = vi.fn();
    await wear(wardrobe, view.body, [GLOVES, 'models/items/no-sculpt-of-it'], prepare);
    expect(worn()!.skeleton).toBe(skin.skeleton);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(worn()!.castShadow).toBe(false);
    // The body's program: no other to link in the middle of a game.
    const key = (m: SkinnedMesh) => (m.material as Material).customProgramCacheKey();
    expect(key(worn()!)).toBe(key(skin));
    wardrobe.wear(view.body, [GLOVES], prepare);
    expect(prepare).toHaveBeenCalledTimes(1);
    wardrobe.wear(view.body, []);
    expect(worn()).toBeUndefined();
    expect(skin.geometry).toBe(whole);
  });

  it('hides the hands under the gloves, and no other skin', async () => {
    const wardrobe = new Wardrobe();
    const { view, skin } = stand();
    const whole = skin.geometry;
    await wear(wardrobe, view.body, [GLOVES]);
    const bare = skin.geometry;
    const drawn = (g: typeof bare) =>
      new Set(Array.from(g.getIndex()!.array).slice(0, g.userData.full as number));
    const left = drawn(bare);
    const gone = [...drawn(whole)].filter((i) => !left.has(i));
    expect(gone.length).toBeGreaterThan(1000);
    const { joints } = readBody(bytes('body'));
    const { skinIndex, skinWeight } = whole.attributes;
    const most = (i: number) => {
      const w = [0, 1, 2, 3].map((k) => skinWeight!.getComponent(i, k));
      return joints[skinIndex!.getComponent(i, w.indexOf(Math.max(...w)))]!;
    };
    for (const i of gone) expect(most(i)).toMatch(/^(Hand|Thumb|Index|Middle|Ring|Pinky|LowerArm)/);
    // Not one point of a finger is left to come through.
    for (const i of left) expect(most(i)).not.toMatch(/^(Thumb|Index|Middle|Ring|Pinky)/);
    // The copy for shadows has the hands still: the gloves throw none.
    const shadows = (g: typeof bare) => {
      const { full, far, least } = g.userData as Record<string, number>;
      return g.getIndex()!.count - full! - far! - least!;
    };
    expect(shadows(bare)).toBe(shadows(whole));
  });

  it('fades as the body does, put on before or meanwhile', async () => {
    const wardrobe = new Wardrobe();
    const { view, worn } = stand();
    view.setOpacity(0.5);
    await wear(wardrobe, view.body, [GLOVES]);
    const own = () => worn()!.material as Material;
    expect([own().transparent, own().opacity]).toEqual([true, 0.5]);
    view.setOpacity(1);
    expect([own().transparent, own().opacity]).toEqual([false, 1]);
    // Its own copy: another who wears a pair doesn't fade with it.
    const other = stand();
    await wear(wardrobe, other.view.body, [GLOVES]);
    view.setOpacity(0.3);
    expect((other.worn()!.material as Material).opacity).toBe(1);
  });

  it('goes with a hand that is cut off, which has its skin', async () => {
    const wardrobe = new Wardrobe();
    const { view } = stand();
    await wear(wardrobe, view.body, [GLOVES]);
    const piece = buildSeveredPiece(view.body, findBone(view.body, 'Hand.L')!)!;
    const parts: number[] = [];
    piece.traverse((o) => {
      const count = (o as SkinnedMesh).geometry?.getIndex()?.count;
      if (count) parts.push(count / 3);
    });
    expect(parts).toHaveLength(2);
    for (const triangles of parts) expect(triangles).toBeGreaterThan(400);
  });

  it('keeps to the hands as the arms move', async () => {
    const wardrobe = new Wardrobe();
    const { view, skin, worn } = stand();
    await wear(wardrobe, view.body, [GLOVES]);
    view.root.updateMatrixWorld(true);
    const at = new Vector3();
    const hands = ['Hand.L', 'Hand.R'].map((n) =>
      findBone(view.body, n)!.getWorldPosition(new Vector3()),
    );
    skin.skeleton.update();
    for (let i = 0; i < worn()!.geometry.getAttribute('position').count; i += 7) {
      worn()!.getVertexPosition(i, at).applyMatrix4(worn()!.matrixWorld);
      expect(Math.min(...hands.map((h) => h.distanceTo(at)))).toBeLessThan(0.24);
    }
  });

  it('closes an empty hand to a fist in a fight, in the glove and without', async () => {
    const wardrobe = new Wardrobe();
    const { view, root, skin } = stand();
    await wear(wardrobe, view.body, [GLOVES]);
    const { skeleton } = skin;
    // As the graphics card has it: the fist is only in the matrices, not in the bones.
    const at = (name: string, from: string) => {
      const bones = skeleton.bones.map((b) => b.name.replace('.', ''));
      const rest = new Matrix4().copy(skeleton.boneInverses[bones.indexOf(from)]!).invert();
      return new Vector3()
        .setFromMatrixPosition(rest)
        .applyMatrix4(
          new Matrix4().fromArray(skeleton.boneMatrices as Float32Array, bones.indexOf(name) * 16),
        );
    };
    // From each finger's tip to where its knuckle is.
    const tips = () => {
      skeleton.update();
      return ['Index', 'Middle', 'Ring', 'Pinky'].flatMap((finger) =>
        ['L', 'R'].map((side) => {
          const [knuckle, last, before] = [2, 4, 3].map((n) => `${finger}${n}${side}`);
          const tip = at(last!, last!).multiplyScalar(2).sub(at(last!, before!));
          return tip.distanceTo(at(`Hand${side}`, knuckle!));
        }),
      );
    };
    const open = tips();
    followFights(root, () => ({ combatLayer: { weight: 1 } }) as never);
    // (It goes into a fight by the clock.)
    const now = performance.now();
    const clock = vi.spyOn(performance, 'now');
    for (let i = 1; i <= 10; i++) {
      clock.mockReturnValue(now + (i * 1000) / 30);
      view.update({ mode: 'GROUND', speed: 0, action: 'NONE' } as never, 1 / 30);
      root.updateMatrixWorld(true);
    }
    clock.mockRestore();
    // Closed round a flashlight that isn't there, as it was, they stay 48 to 64 mm off.
    tips().forEach((d, i) => expect(d).toBeLessThan(Math.min(0.045, open[i]!)));
  });
});
