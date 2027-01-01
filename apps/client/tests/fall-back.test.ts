/**
 * Struck down from the front (#310): one foot catches the body and stays, the other follows, then the
 * knees give and it drops. In the first cut it glided back on one stiff leg with the other in the air,
 * and settled on the ground as if let down on a rope.
 */
import { BODY_FRAMES, DEFAULT_APPEARANCE } from '@fch/protocol';
import { type Object3D, type SkinnedMesh, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
const BONES = ['FootL', 'FootR', 'Hips', 'Chest', 'Head', 'HandL', 'HandR'] as const;
type Picture = Record<(typeof BONES)[number], Vector3> & { seat: number };

/** How high the lowest skin of its hips is (m). (The bone comes down as they roll back; the seat does not.) */
function seatOf(root: Object3D): number {
  const v = new Vector3();
  let low = Infinity;
  root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    mesh.skeleton.update();
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    for (let i = 0; i < position!.count; i++) {
      let most = 0;
      for (let k = 1; k < 4; k++)
        if (skinWeight!.getComponent(i, k) > skinWeight!.getComponent(i, most)) most = k;
      if (mesh.skeleton.bones[skinIndex!.getComponent(i, most)]!.name !== 'Hips') continue;
      low = Math.min(low, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y);
    }
  });
  return low;
}

/** Every picture from the one the last fist lands in. */
async function fall(frame: (typeof BODY_FRAMES)[number]): Promise<Picture[]> {
  const stage = await fightStage({
    fps: FPS,
    weapon: null,
    foes: [{ ahead: 1.3, right: 0 }],
    health: 12,
    appearance: { ...DEFAULT_APPEARANCE, bodyFrame: frame },
  });
  const pictures: Picture[] = [];
  for (let f = -20; f < 100; f++) {
    const t = f / FPS;
    stage.input.touchAction(
      'attackLight',
      [0.4, 0.72, 1.05].some((at) => t >= at && t < at + 0.07),
    );
    stage.step();
    const { action, view } = stage.seen().find((s) => s.id !== stage.me)!;
    view.character!.fallsClear();
    if (action !== 'DEFEATED') continue;
    view.root.updateWorldMatrix(true, true);
    pictures.push({
      ...(Object.fromEntries(
        BONES.map((n) => [n, view.root.getObjectByName(n)!.getWorldPosition(new Vector3())]),
      ) as Record<(typeof BONES)[number], Vector3>),
      seat: seatOf(view.root),
    });
  }
  stage.dispose();
  return pictures;
}

const over = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

/* Loading the bodies is not part of a case's time. */
beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe.each(BODY_FRAMES)('%s goes over backwards', (frame) => {
  it('steps twice, drops, and lies', async () => {
    const all = await fall(frame);
    const first = (from: number, is: (p: Picture) => boolean) => {
      const i = all.findIndex((p, k) => k >= from && is(p));
      expect(i).toBeGreaterThanOrEqual(0);
      return i;
    };
    // The right foot lifts, comes down behind it, and stays there until the knees have given.
    const lifts = first(0, (p) => p.FootR.y > 0.055);
    const lands = first(lifts, (p) => p.FootR.y < 0.045);
    expect(over(all[lands]!.FootR, all[0]!.FootR), 'the first step').toBeGreaterThan(0.35);
    for (let i = lands; i < lands + 6; i++)
      expect(over(all[i]!.FootR, all[lands]!.FootR), `it stands, ${i}`).toBeLessThan(0.03);
    // The left one follows, is in the air for no longer than a step takes, and stands as well.
    const follows = first(lands, (p) => p.FootL.y > 0.05);
    const stands = first(follows, (p) => p.FootL.y < 0.05);
    expect(stands - follows, 'the other foot in the air').toBeLessThanOrEqual(5);
    expect(over(all[stands]!.FootL, all[0]!.FootL), 'the second step').toBeGreaterThan(0.2);

    // The seat goes down quicker and quicker, and stops where it hits.
    const drops = all.map((p, i) => (i ? all[i - 1]!.Hips.y - p.Hips.y : 0));
    const sits = first(stands, (p) => p.Hips.y < 0.2);
    const fastest = drops.indexOf(Math.max(...drops));
    expect(drops[fastest]!, 'how fast it drops').toBeGreaterThan(0.1);
    expect(sits - fastest, 'the last pictures are the fastest').toBeLessThanOrEqual(1);
    for (let i = sits + 1; i < all.length; i++)
      expect(Math.abs(all[i]!.seat - all[i - 1]!.seat), `the seat, ${i}`).toBeLessThan(0.03);
    expect(over(all.at(-1)!.Hips, all[sits]!.Hips), 'it skids').toBeLessThan(0.25);

    // Then the back; the arms last.
    const back = first(sits, (p) => p.Chest.y < 0.2);
    const arms = first(sits, (p) => p.HandL.y < 0.2);
    expect(back).toBeGreaterThan(sits);
    expect(back - sits, 'from the seat to the back').toBeLessThanOrEqual(6);
    expect(arms).toBeGreaterThan(back);
    expect(all.length).toBeGreaterThan(arms + 10);
  });
});
