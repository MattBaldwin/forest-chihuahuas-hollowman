import { Group, type Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { FlyingPiece } from '../src/combat-fx/flying-piece';
import { buildSeveredPiece, findBone } from '../src/combat-fx/severed-parts';
import { loadRealRig } from './fixtures/real-rig';

const FPS = 30;
const v = new Vector3();

/** The highest and lowest vertex of a piece over the ground (m). */
function heights(
  piece: Group,
  ground: (x: number, z: number) => number = () => 0,
): [number, number] {
  piece.updateMatrixWorld(true);
  let low = Infinity;
  let high = -Infinity;
  for (const child of piece.children) {
    const mesh = child as Mesh;
    const at = mesh.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld);
      const y = v.y - ground(v.x, v.z);
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
  }
  return [low, high];
}

describe('a severed part', () => {
  it.each(['MASCULINE', 'FEMININE'] as const)('lies down where it lands: %s', async (frame) => {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(
      PLAYER_RIGS[frame],
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
    );
    new Group().add(view.root);
    view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 0.1);
    for (const bone of ['UpperArm.L', 'UpperArm.R', 'LowerLeg.L', 'LowerLeg.R', 'Head']) {
      // Coming off every way, and turning every way.
      for (let k = 0; k < 24; k++) {
        const group = buildSeveredPiece(view.body, findBone(view.body, bone)!)!;
        const turn = (n: number, most: number) => Math.sin(k * n + 1) * most;
        const piece = new FlyingPiece(
          group,
          new Vector3(turn(1.7, 2.5), 2.4 + (k % 5) / 5, turn(2.9, 2.5)),
          new Vector3(turn(3.1, 7), turn(4.3, 5), turn(5.7, 7)),
        );
        let landed = -1;
        let rests = -1;
        for (let f = 0; f < 4 * FPS && rests < 0; f++) {
          if (piece.update(1 / FPS, () => 0) && landed < 0) landed = f;
          if (piece.resting) rests = f;
          expect(heights(group)[0], `${bone} ${k}, frame ${f}: in the ground`).toBeGreaterThan(
            -0.02,
          );
        }
        const [low, high] = heights(group);
        expect(rests, `${bone} ${k}: comes to rest`).toBeGreaterThan(0);
        // (A round one springs back first.)
        expect(rests - landed, `${bone} ${k}: frames till it lies`).toBeLessThan(
          bone === 'Head' ? FPS : 12,
        );
        expect(Math.abs(low), `${bone} ${k}: over the ground`).toBeLessThan(0.02);
        if (bone !== 'Head') expect(high, `${bone} ${k}: stands up`).toBeLessThan(0.25);
      }
    }
  });

  it('comes to lie across the view, wherever that is from, with its shade under it (#372)', async () => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(
      PLAYER_RIGS.MASCULINE,
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
    );
    new Group().add(view.root);
    view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 0.1);
    for (let k = 0; k < 24; k++) {
      const group = buildSeveredPiece(view.body, findBone(view.body, 'LowerArm.R')!)!;
      const turn = (n: number, most: number) => Math.sin(k * n + 1) * most;
      const piece = new FlyingPiece(
        group,
        new Vector3(turn(1.7, 2.5), 2.4, turn(2.9, 2.5)),
        new Vector3(turn(3.1, 7), turn(4.3, 5), turn(5.7, 7)),
      );
      const eye = new Vector3(Math.sin(k) * 5, 1.8, Math.cos(k) * 5);
      const before = group.quaternion.clone();
      let turned = 0;
      for (let f = 0; f < 4 * FPS && !piece.resting; f++) {
        before.copy(group.quaternion);
        piece.update(1 / FPS, () => 0, eye);
        turned = Math.max(turned, before.angleTo(group.quaternion));
      }
      expect(piece.resting, `${k}: comes to rest`).toBe(true);
      expect(turned, `${k}: jumps round`).toBeLessThan(1.2);
      expect(heights(group)[1], `${k}: stands up`).toBeLessThan(0.25);
      const shade = piece.footprint({ x: 0, z: 0, ground: 0, radius: 0, height: 0 }, () => 0);
      const [lx, lz] = [shade.x - eye.x, shade.z - eye.z];
      const off = Math.abs(shade.alongX! * lx + shade.alongZ! * lz) / Math.hypot(lx, lz);
      expect(Math.acos(Math.min(1, off)), `${k}: points away`).toBeGreaterThan(0.85);
      expect(shade.height).toBeLessThan(0.02);
      expect(shade.long, `${k}: a long shade`).toBeGreaterThan(1.4);
      expect(shade.radius).toBeLessThan(0.15);
    }
  });

  it('lies along a slope: no end in it, none over it, and it stays where it lay down', async () => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(
      PLAYER_RIGS.MASCULINE,
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
    );
    new Group().add(view.root);
    view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 0.1);
    const slope = (x: number, z: number) => 0.35 * x - 0.2 * z;
    for (const bone of ['UpperArm.R', 'LowerLeg.L']) {
      for (let k = 0; k < 12; k++) {
        const group = buildSeveredPiece(view.body, findBone(view.body, bone)!)!;
        const turn = (n: number, most: number) => Math.sin(k * n + 1) * most;
        const piece = new FlyingPiece(
          group,
          new Vector3(turn(1.7, 2.5), 2.4, turn(2.9, 2.5)),
          new Vector3(turn(3.1, 7), turn(4.3, 5), turn(5.7, 7)),
        );
        for (let f = 0; f < 4 * FPS && !piece.resting; f++) piece.update(1 / FPS, slope);
        expect(piece.resting, `${bone} ${k}: comes to rest`).toBe(true);
        const lies = group.position.clone();
        for (let f = 0; f < FPS; f++) piece.update(1 / FPS, slope);
        expect(group.position.distanceTo(lies), `${bone} ${k}: slides`).toBe(0);
        const [low, high] = heights(group, slope);
        expect(Math.abs(low), `${bone} ${k}: over the slope`).toBeLessThan(0.02);
        expect(high, `${bone} ${k}: stands up`).toBeLessThan(0.25);
      }
    }
  });
});
