import { Box3, type Mesh, type Object3D, Scene, type SkinnedMesh, Vector3 } from 'three';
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

describe('a severed piece keeps the skinned shader programs (#339)', () => {
  it('is skinned meshes on one still bone, drawn where the cut put them', async () => {
    const rig = await loadRealRig('FEMININE');
    const view = new CharacterView(
      PLAYER_RIGS.FEMININE,
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
    );
    const scene = new Scene();
    scene.add(view.root);
    for (let i = 0; i < 5; i++) view.update(IDLE, 0.1);
    const sources = new Map<string, SkinnedMesh>();
    view.body.traverse((o) => {
      if ((o as SkinnedMesh).isSkinnedMesh) sources.set(o.name, o as SkinnedMesh);
    });
    const pieces = ['Head', 'UpperArm.L'].map((name) => {
      const piece = buildSeveredPiece(view.body, findBone(view.body, name)!)!;
      scene.add(piece);
      return piece;
    });
    scene.updateMatrixWorld(true);
    const skeletons = new Set<unknown>();
    const p = new Vector3();
    let parts = 0;
    for (const piece of pieces) {
      for (const child of piece.children) {
        const source = sources.get(child.name);
        if (!source) continue;
        parts++;
        const part = child as SkinnedMesh;
        // Skinned like the body it came from, so the body's programs draw it; same attributes.
        expect(part.isSkinnedMesh, child.name).toBe(true);
        expect(Object.keys(part.geometry.attributes).sort(), child.name).toEqual(
          Object.keys(source.geometry.attributes).sort(),
        );
        expect(part.material).toBe(source.material);
        skeletons.add(part.skeleton);
        // Skinning moves no vertex: each is drawn where the bake put it.
        part.skeleton.update();
        const position = part.geometry.getAttribute('position');
        for (let v = 0; v < position.count; v += 97) {
          part.getVertexPosition(v, p);
          expect(p.distanceTo(new Vector3().fromBufferAttribute(position, v))).toBeLessThan(1e-6);
        }
      }
    }
    expect(parts).toBeGreaterThan(3);
    expect(skeletons.size, 'one still skeleton for every piece').toBe(1);
  });
});
