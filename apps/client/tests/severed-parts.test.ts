import { Box3, Color, type Mesh, type Object3D, Scene, type SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { buildSeveredPiece, findBone } from '../src/combat-fx/severed-parts';
import { loadRealRig } from './fixtures/real-rig';

const IDLE = { mode: 'IDLE', speed: 0, vy: 0 } as const;

function worldBox(root: Object3D, keep: (o: Object3D) => boolean): Box3 {
  root.updateMatrixWorld(true);
  const box = new Box3();
  root.traverse((o) => {
    if (!(o as Mesh).isMesh || (o as SkinnedMesh).isSkinnedMesh || !keep(o)) return;
    const mesh = o as Mesh;
    mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld));
  });
  return box;
}

describe('a severed head', () => {
  it('keeps its hair where the head was', async () => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(
      PLAYER_RIGS.MASCULINE,
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
    );
    const scene = new Scene();
    scene.add(view.root);
    for (let i = 0; i < 5; i++) view.update(IDLE, 0.1);
    const head = findBone(view.body, 'Head')!;
    const isHair = (o: Object3D) => o.name.startsWith('Hair_') && o.visible;
    const before = worldBox(view.body, isHair);
    expect(before.isEmpty()).toBe(false);

    const piece = buildSeveredPiece(view.body, head)!;
    scene.add(piece);
    // The piece's rigid copies (hair) are placed by a fixed matrix under the piece.
    const hair = worldBox(piece, (o) => !o.matrixAutoUpdate && isHair(o));
    expect(hair.isEmpty()).toBe(false);
    const centre = (b: Box3) => b.getCenter(new Vector3());
    expect(centre(hair).distanceTo(centre(before)), 'hair moved off the head (m)').toBeLessThan(
      0.02,
    );

    // The body's own head (hair included) collapses, through the death fall.
    view.sever('Head', new Vector3());
    for (let i = 0; i < 26; i++) view.update({ ...IDLE, action: 'DEFEATED' }, 0.1);
    const left = worldBox(view.body, isHair);
    expect(left.getSize(new Vector3()).length(), 'hair left on the body (m)').toBeLessThan(0.001);
  });
});

describe('a part cut from a faded, outlined body (#296 round 12)', () => {
  it("copies none of the body's depth twins or outline hulls", async () => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(
      PLAYER_RIGS.MASCULINE,
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
    );
    const scene = new Scene();
    scene.add(view.root);
    for (let i = 0; i < 3; i++) view.update(IDLE, 0.1);
    // A downed teammate: faded (depth twins) and outlined (hulls).
    view.setOpacity(0.88);
    view.setOutline(new Color(1, 0.4, 0.6));
    let twins = 0;
    view.body.traverse((o) => {
      if (o.userData.fchDepthTwin === true) twins++;
    });
    expect(twins, 'the faded body has depth twins and hulls').toBeGreaterThan(0);
    const piece = buildSeveredPiece(view.body, findBone(view.body, 'UpperArmR')!)!;
    const copied: string[] = [];
    piece.traverse((o) => {
      const m = (o as Mesh).material as { type?: string } | undefined;
      if (m && !Array.isArray(m) && m.type === 'MeshBasicMaterial') copied.push(o.name);
    });
    expect(copied).toEqual([]);
  });
});
