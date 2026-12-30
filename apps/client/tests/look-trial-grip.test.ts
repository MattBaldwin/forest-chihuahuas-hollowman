import { readFileSync } from 'node:fs';
import { type BufferAttribute, Matrix4, Object3D, type SkinnedMesh, Texture, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { FlashlightHold, HOLD_TUNING } from '../src/characters/flashlight-hold';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { createFlashlightModel } from '../src/engine/lighting/flashlight-model';
import { readBody } from '../src/scenes/look-trial/body';
import { standOn } from '../src/scenes/look-trial/footing';
import { GRIP, TrialPlayer } from '../src/scenes/look-trial/player';
import { loadRealRig } from './fixtures/real-rig';

/** The bare barrel, between its rings (metres). */
const BARREL = 0.0131;

/** The flashlight held ahead, standing: the skin of the body, and the light. */
async function holding(): Promise<{ mesh: SkinnedMesh; lamp: Object3D }> {
  Object.assign(HOLD_TUNING, GRIP);
  standOn(() => 0);
  const theirs = await loadRealRig('FEMININE');
  const Dressing = TrialPlayer as unknown as new (
    body: unknown,
    paint: unknown,
  ) => { dress(rigs: unknown): Record<string, typeof theirs> };
  const file = readFileSync('src/scenes/look-trial/body.bin');
  const paint = { color: new Texture(), relief: new Texture() };
  const rig = new Dressing(readBody(new Uint8Array(file).buffer), paint).dress({
    FEMININE: theirs,
    MASCULINE: theirs,
  }).FEMININE!;
  const view = new CharacterView(PLAYER_RIGS.FEMININE, rig.source, rig.clips);
  view.groundAt = () => 0;
  const hold = new FlashlightHold(createFlashlightModel(8));
  const root = new Object3D();
  root.add(view.root);
  const [lens, way] = [new Vector3(), new Vector3()];
  // Its lens is what tells the body that the light is on.
  hold.model.root.getObjectByName('flashlight-glow')!.visible = true;
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  for (let i = 0; i < 180; i++) {
    clock.mockReturnValue(1000 + (i * 1000) / 60);
    view.update({ mode: 'GROUND', speed: 0, action: 'NONE' } as never, 1 / 60);
    root.updateMatrixWorld(true);
    hold.bind(view.root);
    hold.update(new Vector3(0, 0, -1), 0, true, 1 / 60, lens, way);
  }
  clock.mockRestore();
  root.updateMatrixWorld(true);
  let mesh!: SkinnedMesh;
  view.root.traverse((o) => {
    if (o.constructor.name === 'BodyMesh') mesh = o as SkinnedMesh;
  });
  mesh.skeleton.update();
  hold.model.root.updateWorldMatrix(true, false);
  return { mesh, lamp: hold.model.root };
}

/** How far the skin of each finger bone is from the barrel it is closed on (millimetres). */
async function gaps(): Promise<Map<string, number[]>> {
  const { mesh, lamp } = await holding();
  const from = new Vector3().setFromMatrixPosition(lamp.matrixWorld);
  const along = new Vector3().setFromMatrixColumn(lamp.matrixWorld, 1).normalize();
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes as Record<
    string,
    BufferAttribute
  >;
  const { index, userData } = mesh.geometry;
  const near = index!.array.slice(0, userData.full as number);
  const out = new Map<string, number[]>();
  const at = new Vector3();
  const skinned = new Vector3();
  const turn = new Matrix4();
  for (const i of new Set(near)) {
    const k = [0, 1, 2, 3].find((c) => skinWeight!.getComponent(i, c) > 0.5);
    if (k === undefined) continue;
    const bone = mesh.skeleton.bones[skinIndex!.getComponent(i, k)]!.name;
    if (!/^(Thumb|Index|Middle|Ring|Pinky)\dR$/.test(bone)) continue;
    // As the graphics card does it: three's own `getVertexPosition` goes by the bones, and the fist
    // is only in the matrices made from them.
    skinned.set(0, 0, 0);
    for (let c = 0; c < 4; c++) {
      at.fromBufferAttribute(position!, i).applyMatrix4(mesh.bindMatrix);
      at.applyMatrix4(
        turn.fromArray(mesh.skeleton.boneMatrices!, skinIndex!.getComponent(i, c) * 16),
      );
      skinned.addScaledVector(at, skinWeight!.getComponent(i, c));
    }
    at.copy(skinned).applyMatrix4(mesh.bindMatrixInverse).applyMatrix4(mesh.matrixWorld).sub(from);
    at.addScaledVector(along, -at.dot(along));
    const list = out.get(bone) ?? [];
    out.set(bone, list);
    list.push((at.length() - BARREL) * 1000);
  }
  return out;
}

describe("the look trial player's grip on the flashlight", () => {
  it('closes all of each finger on the barrel, and none of it goes in', async () => {
    const found = await gaps();
    const nearest = (bone: string) => Math.min(...found.get(bone)!);
    for (const finger of ['Index', 'Middle', 'Ring', 'Pinky'])
      for (const joint of [3, 4]) {
        const gap = nearest(`${finger}${joint}R`);
        expect(gap, `${finger}, bone ${joint}, off the barrel (mm)`).toBeLessThan(3);
        // Flesh gives a little.
        expect(gap, `${finger}, bone ${joint}, inside the barrel (mm)`).toBeGreaterThan(-5);
      }
    expect(nearest('Thumb4R')).toBeLessThan(3);
    expect(nearest('Thumb4R')).toBeGreaterThan(-5);
  });

  it('shows the back of the hand to whoever is behind, and not its edge', async () => {
    const { mesh } = await holding();
    const i = mesh.skeleton.bones.findIndex((b) => b.name === 'HandR');
    // In the rest pose the arm is out to the side, its palm down. (The light points along -z.)
    const back = new Vector3(0, 1, 0)
      .transformDirection(mesh.skeleton.boneInverses[i]!)
      .transformDirection(mesh.skeleton.bones[i]!.matrixWorld);
    // (Along the barrel, as it was, nothing of it: 0.)
    expect(back.z).toBeGreaterThan(0.3);
    expect(back.y).toBeGreaterThan(0.3);
  });
});
