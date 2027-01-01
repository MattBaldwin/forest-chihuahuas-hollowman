/**
 * One struck down bent double is turned to where it falls (#440), and in the picture it is struck in it is
 * seen where it was: for one picture it had been whirled round to face whoever struck it.
 */
import { Bone, Group, Object3D, Quaternion, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { GOES_OVER } from '../src/characters/fall-clip';
import { FallsClear } from '../src/characters/falls-clear';

const DEGREES = Math.PI / 180;

it.each([0, 70, 160, -100])('leaning %i degrees round', (round) => {
  const [root, model, body, hips, head] = [
    new Group(),
    new Object3D(),
    new Bone(),
    new Bone(),
    new Bone(),
  ];
  root.add(model);
  model.add(body);
  body.add(hips);
  hips.add(head);
  root.rotation.y = 0.4;
  model.rotation.y = Math.PI;
  body.rotation.set(0.3, 0.2, 0.1);
  hips.position.set(0.1, 0.8, 0.2);
  root.updateMatrixWorld(true);
  const lean = new Vector3(0, 0, -0.5).applyAxisAngle(new Vector3(0, 1, 0), round * DEGREES);
  head.position.copy(hips.worldToLocal(hips.getWorldPosition(new Vector3()).add(lean)));
  root.updateMatrixWorld(true);
  const seen = () => [
    hips.getWorldPosition(new Vector3()),
    head.getWorldPosition(new Vector3()),
    new Vector3(1, 0, 0).applyQuaternion(hips.getWorldQuaternion(new Quaternion())),
  ];
  const before = seen();
  const falls = new FallsClear({ hips, head });
  falls.struck(lean.x, lean.z);
  expect(falls.fallsBack(root, [], true)).toBe(false);
  falls.seenFrom(model);
  seen().forEach((p, i) => expect(p.distanceTo(before[i]!)).toBeLessThan(1e-6));

  // ... and its fall, to the right of where its root looks, goes the way it leans.
  falls.update(1 / 30, true, model, []);
  const turned = model.rotation.y - Math.PI;
  const goes = new Vector3(0, 0, -1).applyAxisAngle(
    new Vector3(0, 1, 0),
    root.rotation.y + turned - GOES_OVER,
  );
  expect(goes.angleTo(lean)).toBeLessThan(1e-6);
});
