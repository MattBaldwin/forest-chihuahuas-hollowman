/**
 * One struck down is on the ground all the way (#440). Felled bent double, the whole body hung up to
 * 25 cm over the grass for seven pictures, and had its feet 12 cm in the ground before that: its fall
 * was carried by one stiff arm, and what else posed the body had moved that arm. Measured on every fifth vertex,
 * in the bodies the game draws. And nobody lies there with an arm up in the air: what keeps the back of
 * a clawing enemy from whoever it strikes still had hold of the dead.
 *
 * To be on the ground is not to lie on it: for that it was enough that anything touched, a hand or the seat. One
 * felled upright lay there like somebody doing a plank, his head and his shoulders 10 to 27 cm up. So his head
 * and both his shoulder blades are asked for, each against the ground under it. And nobody is pulled down:
 * his hips come down no faster than they fall, which took a tenth of a second for half a metre.
 */
import { type Object3D, Quaternion, type SkinnedMesh, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** What it may be off the ground, over it or in it (m). */
const OVER = 0.03;
const IN = 0.04;
/** ... and while it falls freely, knocked down a slope for one. */
const FREELY = 0.065;
const FALLS = 40;
/** From then on it lies, and no hand is higher than this over the ground (m). */
const LIES = 24;
const HAND = 0.3;
/** ... and that within so many pictures after the trunk has landed. */
const AFTER = 6;
/** ... and its back and its head within so many (down a slope it falls further, and lands later). */
const SPREADS = 10;
/** Felled upright his head is no further than this over the ground under it, and his shoulder blades (m). */
const HEAD_LIES = 0.03;
const BACK_LIES = 0.04;
/** (The older body's back is hollow there: it lies on its ribs, 2 cm up, with this under the blades.) */
const HOLLOW = 0.08;
/** What falls gets faster by this (m/s per picture), and a little for the ground it slides along. */
const FASTER = 9.81 / FPS + 0.25;
/** Bent this low as it is struck down (the head, m), it does not straighten up first: no more than this (m). */
const BENT = 1.3;
const RISES = 0.06;

/** No limb, and not its head, turns by more than this from one picture to the next (degrees). */
const FLIPS = 52;
const LIMBS = [
  ['UpperArmL', 'LowerArmL'],
  ['LowerArmL', 'HandL'],
  ['UpperArmR', 'LowerArmR'],
  ['LowerArmR', 'HandR'],
  ['UpperLegL', 'LowerLegL'],
  ['LowerLegL', 'FootL'],
  ['UpperLegR', 'LowerLegR'],
  ['LowerLegR', 'FootR'],
] as const;

const v = new Vector3();
/** The bone that the lowest place goes with. */
let of = '';
function lowest(
  root: { traverse(each: (o: never) => void): void },
  ground: (x: number, z: number) => number,
): number {
  let low = Infinity;
  root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    mesh.skeleton.update();
    for (let i = 0; i < mesh.geometry.attributes.position!.count; i += 5) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      const over = v.y - ground(v.x, v.z);
      if (over >= low) continue;
      low = over;
      const { skinIndex, skinWeight } = mesh.geometry.attributes;
      let most = 0;
      for (let k = 1; k < 4; k++)
        if (skinWeight!.getComponent(i, k) > skinWeight!.getComponent(i, most)) most = k;
      of = mesh.skeleton.bones[skinIndex!.getComponent(i, most)]!.name;
    }
  });
  return low;
}

type Root = { traverse(each: (o: never) => void): void; getObjectByName(name: string): never };
/** How high over the ground under it the skin of its head, of each shoulder blade and of its trunk is (m). */
function lies(root: Root, ground: (x: number, z: number) => number) {
  const bone = (name: string) =>
    (root.getObjectByName(name) as Object3D).getWorldPosition(new Vector3());
  const [left, right, hips, head] = [
    bone('UpperArmL'),
    bone('UpperArmR'),
    bone('Hips'),
    bone('Head'),
  ];
  const along = head.sub(hips).setY(0).normalize();
  const across = left.clone().sub(right).setY(0).normalize();
  const middle = left.add(right).multiplyScalar(0.5);
  const high = { head: Infinity, bladeL: Infinity, bladeR: Infinity, trunk: Infinity };
  root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    mesh.skeleton.update();
    for (let i = 0; i < position!.count; i += 5) {
      let most = 0;
      for (let k = 1; k < 4; k++)
        if (skinWeight!.getComponent(i, k) > skinWeight!.getComponent(i, most)) most = k;
      const { name } = mesh.skeleton.bones[skinIndex!.getComponent(i, most)]!;
      if (!/Head|Chest|Shoulder|Torso|Abdomen|Hips/.test(name)) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      const over = v.y - ground(v.x, v.z);
      if (name === 'Head') {
        high.head = Math.min(high.head, over);
        continue;
      }
      high.trunk = Math.min(high.trunk, over);
      v.sub(middle);
      const side = v.dot(across);
      if (/Abdomen|Hips/.test(name) || Math.abs(v.dot(along)) > 0.12 || Math.abs(side) < 0.05)
        continue;
      const blade = side > 0 ? 'bladeL' : 'bladeR';
      high[blade] = Math.min(high[blade], over);
    }
  });
  return high;
}

it.each(
  [true, false].flatMap((trial) =>
    [
      { weapon: null, ahead: 1.3, health: 9, taps: [0.4, 0.8, 1.2, 1.6] },
      { weapon: null, ahead: 1.3, health: 12, taps: [0.4, 0.8, 1.2, 1.6, 2, 2.4] },
      { weapon: 'item.stick', ahead: 1.5, health: 12, taps: [0.4, 0.72, 1.05, 1.9, 2.2, 2.5] },
      { weapon: 'item.stick', ahead: 1.5, health: 20, taps: [0.4, 1.3, 2.2] },
    ].flatMap((fight) => [0, 0.2, -0.2].map((slope) => ({ trial, slope, ...fight }))),
  ),
)(
  '$weapon, $health, its own sculpt $trial, slope $slope: it never hangs over the ground',
  async (fight) => {
    const ground = (x: number, z: number) => fight.slope * (x - 0.5 * z - 0.6);
    // (What lays a body along a slope keeps its own time.)
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const stage = await fightStage({
      ground,
      fps: FPS,
      foe: 'enemy.hollowed',
      foes: [{ ahead: fight.ahead, right: 0 }],
      weapon: fight.weapon,
      health: fight.health,
      assist: true,
      trial: fight.trial,
    });
    const presses = fight.taps.map((t) => Math.round(t * FPS));
    let down = 0;
    let head = 0;
    let hips = NaN;
    let falls = 0;
    const pointed = new Map<string, Vector3>();
    let landed = Infinity;
    while (stage.t < 9 && down < FALLS) {
      const f = Math.round(stage.t * FPS);
      if (presses.some((p) => f % 90 === p)) stage.input.touchAction('attackLight', true);
      if (presses.some((p) => f % 90 === p + 2)) stage.input.touchAction('attackLight', false);
      now += 1000 / FPS;
      stage.step();
      for (const { id, action, view } of stage.seen()) {
        if (id === stage.me) continue;
        view.character!.fallsClear();
        if (action !== 'DEFEATED') continue;
        down++;
        view.root.updateWorldMatrix(true, true);
        const high = view.root.getObjectByName('Head')!.getWorldPosition(v).y;
        if (down === 1) head = high;
        if (head < BENT)
          expect.soft(high - head, `picture ${down}: its head goes up (m)`).toBeLessThan(RISES);
        const bone = (name: string) => view.root.getObjectByName(name)!;
        const points = LIMBS.map(
          ([from, to]) =>
            [
              from as string,
              bone(to).getWorldPosition(new Vector3()).sub(bone(from).getWorldPosition(v)),
            ] as const,
        );
        points.push([
          'Head',
          new Vector3(0, 1, 0).applyQuaternion(bone('Head').getWorldQuaternion(new Quaternion())),
        ]);
        for (const [name, way] of points) {
          const was = pointed.get(name);
          if (was)
            expect
              .soft((way.angleTo(was) * 180) / Math.PI, `picture ${down}: ${name} flips (degrees)`)
              .toBeLessThan(FLIPS);
          pointed.set(name, way);
        }
        const low = lowest(view.root as never, ground);
        const y = view.root.getObjectByName('Hips')!.getWorldPosition(v).y;
        const speed = Number.isNaN(hips) ? 0 : (hips - y) * FPS;
        // (Off the ground only as what falls freely is: it gets faster by all but a little of what it can.)
        const over = speed - falls > 0.8 * (9.81 / FPS) ? FREELY : OVER;
        expect.soft(low, `picture ${down} of the fall: ${of} over it (m)`).toBeLessThan(over);
        expect.soft(-low, `picture ${down} of the fall: ${of} in it (m)`).toBeLessThan(IN);
        expect
          .soft(speed - falls, `picture ${down}: pulled down (m/s more than before)`)
          .toBeLessThan(FASTER);
        hips = y;
        falls = Math.max(0, speed);
        const skin = lies(view.root as never, ground);
        if (skin.trunk < OVER) landed = Math.min(landed, down);
        const { fallsBack: onItsBack } = view.character as unknown as { fallsBack: boolean | null };
        if (down >= Math.max(LIES, landed + SPREADS) && onItsBack) {
          const back = fight.trial ? BACK_LIES : HOLLOW;
          expect.soft(skin.head, `picture ${down}: its head (m)`).toBeLessThan(HEAD_LIES);
          expect.soft(skin.bladeL, `picture ${down}: its left shoulder (m)`).toBeLessThan(back);
          expect.soft(skin.bladeR, `picture ${down}: its right shoulder (m)`).toBeLessThan(back);
        }
        if (down < Math.min(LIES, landed + AFTER)) continue;
        for (const name of ['HandL', 'HandR']) {
          const high = view.root.getObjectByName(name)!.getWorldPosition(v).y - ground(v.x, v.z);
          expect
            .soft(high, `picture ${down}: ${name} of one who lies there (m)`)
            .toBeLessThan(HAND);
        }
      }
    }
    stage.dispose();
    clock.mockRestore();
    expect(down).toBe(FALLS);
    expect(landed + SPREADS, 'seen lying').toBeLessThan(FALLS);
  },
);
