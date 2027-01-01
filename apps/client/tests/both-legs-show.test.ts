import { BODY_FRAMES, DEFAULT_APPEARANCE } from '@fch/protocol';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { fightStage } from './fixtures/fight-stage';

/*
 * On guard one sees that somebody stands on two legs (#310). A fight's camera stands well off to the
 * right behind the player: with one foot 55 cm behind the other, both legs were in one line there,
 * a single trouser leg on a huge boot for as long as nobody struck. Turned to somebody on the right
 * of the picture it is the other way round: there it is the wide guard that is in line.
 */

const FPS = 30;
const PHONES = { upright: 390 / 844, sideways: 844 / 390 };
/** A boot is so wide (m). */
const BOOT = 0.13;
const CHAIN = [0.4, 0.72, 1.05];
/** From here on the last blow's feet are home (pictures after the last tap). */
const HOME = 32;

/** Across the picture from one shin to the other, as so much of a boot's width there. */
async function legs(
  bodyFrame: (typeof BODY_FRAMES)[number],
  aspect: number,
  taps: readonly number[],
  turned = 0,
) {
  const round = (turned * Math.PI) / 180;
  const stage = await fightStage({
    // (The first of them stands straight ahead, whatever is asked: out of the way.)
    foes: [
      { ahead: 6, right: 0 },
      { ahead: 1.3 * Math.cos(round), right: 1.3 * Math.sin(round) },
    ],
    weapon: null,
    fps: FPS,
    assist: true,
    health: 1000,
    appearance: { ...DEFAULT_APPEARANCE, bodyFrame },
  });
  const camera = new ThirdPersonCamera();
  camera.setAspect(aspect);
  const last = Math.round(taps.at(-1)! * FPS);
  const apart: { picture: number; boots: number }[] = [];
  const [a, b] = [new Vector3(), new Vector3()];
  for (let f = -FPS; f < last + HOME + 30; f++) {
    const t = f / FPS;
    stage.input.touchAction(
      'attackLight',
      taps.some((p) => t >= p && t < p + 0.07),
    );
    stage.step();
    const seen = stage.seen();
    const { view } = seen.find((s) => s.id === stage.me)!;
    const me = view.root;
    view.seenFrom = camera.camera.position;
    const foe = seen.filter((s) => s.id !== stage.me).at(-1)!.view.root.position;
    camera.update(
      { focus: me.position, yaw: 0, pitch: 0, aiming: false, side: 1, fighting: true, foe },
      1 / FPS,
    );
    if (f < last + HOME) continue;
    camera.camera.updateMatrixWorld(true);
    const shin = (side: 'L' | 'R', out: Vector3) =>
      me
        .getObjectByName(`LowerLeg${side}`)!
        .getWorldPosition(out)
        .add(me.getObjectByName(`Foot${side}`)!.getWorldPosition(new Vector3()))
        .multiplyScalar(0.5);
    const across = new Vector3().setFromMatrixColumn(camera.camera.matrixWorld, 0);
    const boot = shin('L', a).clone().addScaledVector(across, BOOT).project(camera.camera).x;
    const left = shin('L', a).project(camera.camera).x;
    const right = shin('R', b).project(camera.camera).x;
    apart.push({ picture: f, boots: Math.abs((right - left) / (boot - left)) });
  }
  stage.dispose();
  return apart;
}

/* Loading the bodies is not part of a case's time. */
beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe.each(BODY_FRAMES)('a %s body on guard with bare fists', (frame) => {
  describe.each(Object.entries(PHONES))('the phone %s', (_, aspect) => {
    it.each([
      ['one blow', [0.4], 0],
      ['a chain of three', CHAIN, 0],
      ['a chain to the left', CHAIN, -50],
      ['a chain half to the right', CHAIN, 25],
      ['a chain to the right', CHAIN, 50],
    ] as const)('after %s: a boot fits between the legs one sees', async (_name, taps, turned) => {
      for (const { picture, boots } of await legs(frame, aspect, taps, turned))
        expect(boots, `picture ${picture}: boots' widths`).toBeGreaterThan(1);
    });
  });
});

// Somebody goes round the player, or the view does, and not evenly: from one guard into the other
// each boot steps over once, not to and fro.
it.each(BODY_FRAMES)(
  'a %s body changes its guard once as it is turned past it',
  async (bodyFrame) => {
    const stage = await fightStage({
      foes: [{ ahead: 1.3, right: 0 }],
      weapon: null,
      fps: FPS,
      assist: true,
      health: 1000,
      appearance: { ...DEFAULT_APPEARANCE, bodyFrame },
    });
    const eye = new Vector3();
    const were = [new Vector3(), new Vector3()];
    const at = new Vector3();
    const steps = [0, 0];
    const moves = [false, false];
    // (A guard is kept for two and a half seconds after a blow.)
    const [starts, lasts] = [44, 40];
    for (let f = -FPS; f < starts + lasts + 10; f++) {
      stage.input.touchAction('attackLight', f >= 12 && f < 14);
      stage.step();
      const { view } = stage.seen().find((s) => s.id === stage.me)!;
      const { root } = view;
      // To the edge between the two, there swaying by 3 to either side, and past it.
      const goes = f < starts ? 34 : f < starts + lasts ? 52 + 3 * Math.sin((f - starts) / 3) : 62;
      const round = (goes * Math.PI) / 180;
      eye.set(Math.sin(round), 0, Math.cos(round)).multiplyScalar(4).add(root.position);
      view.seenFrom = eye;
      for (const [i, side] of (['L', 'R'] as const).entries()) {
        root.getObjectByName(`Foot${side}`)!.getWorldPosition(at).setY(0);
        const went = at.distanceTo(were[i]!) > 0.02;
        if (f >= starts && went && !moves[i]) steps[i]!++;
        moves[i] = went;
        were[i]!.copy(at);
      }
    }
    stage.dispose();
    expect(steps, 'steps of the left and the right boot').toEqual([1, 1]);
  },
);
