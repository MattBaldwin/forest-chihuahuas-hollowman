import { Matrix3, Matrix4, type Object3D, type SkinnedMesh, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { findSoles } from '../src/characters/ground-contact';
import { fightStage } from './fixtures/fight-stage';
import { loadRealRig } from './fixtures/real-rig';

/*
 * A boot that stands, stands on the ground as drawn (#310). With the stick both hung 3 cm over it for
 * the whole of a blow: lit ground under the front sole, and in every film that foot read as raised.
 * Measured on the boots that are drawn, every vertex, and not on what the game thinks its soles are.
 */
/** A boot that stands is no further over the ground than this, nor in it (m). */
const [OVER, IN] = [0.01, 0.02];
/** It stands: it went no further than this since the picture before, any way (m a second). */
const STANDS = 0.06;
/** How far the body may be moved to meet the ground it stands on (m): flat, 2 cm under the sim's. */
const SETTLES = 0.03;
const FEET = ['FootL', 'FootR'] as const;

/** The lowest drawn point of each boot (m). */
function boots(body: Object3D): () => number[] {
  const parts: { mesh: SkinnedMesh; foot: number; own: number[] }[] = [];
  body.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible || mesh.layers.mask === 0) return;
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    FEET.forEach((name, foot) => {
      const joint = mesh.skeleton.bones.findIndex((b) => b.name === name);
      const own: number[] = [];
      for (let i = 0; i < skinIndex!.count; i++) {
        let share = 0;
        for (let k = 0; k < 4; k++)
          if (skinIndex!.getComponent(i, k) === joint) share += skinWeight!.getComponent(i, k);
        if (share > 0.9) own.push(i);
      }
      if (own.length) parts.push({ mesh, foot, own });
    });
  });
  const v = new Vector3();
  return () => {
    const low = [Infinity, Infinity];
    for (const { mesh, foot, own } of parts) {
      mesh.skeleton.update();
      for (const i of own)
        low[foot] = Math.min(
          low[foot]!,
          mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y,
        );
    }
    return low;
  };
}

/** A fight at somebody straight ahead: each picture's boots, and what the ground does to the body. */
async function fight(weapon: string | null, taps: readonly number[], fps: number) {
  const stage = await fightStage({ foes: [{ ahead: 1.3, right: 0 }], weapon, fps });
  const own = () => stage.seen().find((s) => s.id === stage.me)!.view.character!;
  let low: (() => number[]) | null = null;
  let was: Vector3[] | null = null;
  const out = [];
  for (let f = Math.round(-1.5 * fps); f < (taps.at(-1)! + 1.4) * fps; f++) {
    const t = f / fps;
    stage.input.touchAction('jump', t > -1.45 && t <= -1.45 + 1.5 / fps);
    stage.input.touchAction(
      'attackLight',
      taps.some((p) => t > p - 1e-6 && t < p + 0.1),
    );
    stage.step();
    if (t < -0.1) continue;
    const me = own();
    me.root.updateWorldMatrix(true, true);
    low ??= boots(me.body);
    const at = FEET.map((n) => me.body.getObjectByName(n)!.getWorldPosition(new Vector3()));
    const lowest = low();
    const stands = at.map((p, i) => was !== null && p.distanceTo(was[i]!) * fps < STANDS);
    out.push({ t, lowest, stands, offset: me.groundOffset, blow: me.swing?.motion });
    was = at;
  }
  stage.dispose();
  return out;
}

describe.each([
  ['the stick', 'item.stick'],
  ['bare hands', null],
] as const)('the boots in a fight with %s (#310)', (_, weapon) => {
  describe.each([60, 30, 20])('at %i pictures a second', (fps) => {
    let seen: Awaited<ReturnType<typeof fight>>;
    beforeAll(async () => {
      seen = [...(await fight(weapon, [0], fps)), ...(await fight(weapon, [0, 1 / 3, 2 / 3], fps))];
    });

    it('stand on the ground, from the first blow to the third', () => {
      let stood = 0;
      for (const { t, lowest, stands, blow } of seen)
        lowest.forEach((y, i) => {
          if (!stands[i]) return;
          stood++;
          const at = `${FEET[i]} at ${t.toFixed(2)} s, ${blow} (m)`;
          expect.soft(y, at).toBeLessThan(OVER);
          expect.soft(y, at).toBeGreaterThan(-IN);
        });
      expect(stood).toBeGreaterThan(seen.length / 2);
    });

    it('and nothing moves the body up or down against them', () => {
      for (const { t, offset } of seen)
        expect.soft(Math.abs(offset), `${t.toFixed(2)} s (m)`).toBeLessThan(SETTLES);
    });
  });
});

it('a punch out of a walk: the hips go down with the knees, they do not drop (#310)', async () => {
  // The walk ends on nearly straight legs. The fists' stance took the body 7 cm lower in two pictures.
  const fps = 60;
  const stage = await fightStage({ foes: [{ ahead: 1.3, right: 0 }], weapon: null, fps });
  const at = new Vector3();
  let was = Number.NaN;
  let struck = false;
  for (let f = 0; f < 3.4 * fps; f++) {
    const t = f / fps;
    stage.input.touchAction('attackLight', (t >= 0.5 && t < 0.6) || (t >= 2.6 && t < 2.7));
    stage.input.setTouchMove(0, t > 1.6 && t < 2.4 ? 1 : 0, false);
    stage.step();
    const me = stage.seen().find((s) => s.id === stage.me)!.view.character!;
    me.root.updateWorldMatrix(true, true);
    const { y } = me.body.getObjectByName('Hips')!.getWorldPosition(at);
    if (t > 2.5) {
      struck ||= me.swing !== null;
      expect.soft(was - y, `down in the picture at ${t.toFixed(2)} s (m)`).toBeLessThan(0.02);
    }
    was = y;
  }
  stage.dispose();
  expect(struck).toBe(true);
});

it('one body worn over another: it stands on the soles that are drawn (#310)', async () => {
  const { source } = await loadRealRig('FEMININE');
  const names = ['Foot.L', 'Foot.R'];
  const model = clone(source);
  model.updateMatrixWorld(true);
  const worn: SkinnedMesh[] = [];
  model.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) worn.push(o as SkinnedMesh);
  });
  // The new one's soles are 3 cm higher than those of the one under it, which no layer shows.
  for (const under of worn) {
    const over = under.clone();
    const foot = under.skeleton.bones.findIndex((b) => b.name === 'FootL');
    if (foot >= 0) {
      const drawn = under.skeleton.bones[foot]!.matrixWorld.clone();
      drawn.multiply(under.skeleton.boneInverses[foot]!).invert();
      const up = new Vector3(0, 0.03, 0).applyMatrix3(new Matrix3().setFromMatrix4(drawn));
      over.bindMatrix = new Matrix4().makeTranslation(up).multiply(under.bindMatrix);
    }
    under.parent!.add(over);
    under.layers.disableAll();
  }
  const heights = (m: Object3D) => {
    m.updateMatrixWorld(true);
    const soles = findSoles(m, names)!;
    return soles.feet.map(
      (n, i) => m.getObjectByName(n)!.localToWorld(soles.points[i]![0].clone()).y,
    );
  };
  const [plain, dressed] = [heights(clone(source)), heights(model)];
  dressed.forEach((y, i) => expect(y - plain[i]!).toBeCloseTo(0.03, 2));
});
