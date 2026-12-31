/**
 * A boot on the ground stays where it is while a fist goes out (#310). Seen from behind on a phone both
 * boots glided forward with every blow and home again after it, and the one behind tipped up whole and
 * showed its sole: whoever punches stands on the back foot, and the front one lifts, lands and carries.
 */
import { BODY_FRAMES, DEFAULT_APPEARANCE } from '@fch/protocol';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** A boot as low as this is on the ground: it shades it (m). */
const DOWN = 0.032;
/** ... and goes no further over it than this, from landing to leaving (m). */
const STAYS = 0.02;
/** No sole stands steeper than this (degrees). */
const TIPS = 30;
/** From the ankle to the ball of the foot, over the ground (m). */
const BALL = 0.14;
/** ... and so far over it: the sole bends no lower (m). */
const THICK = 0.02;
const SIDES = ['L', 'R'] as const;

interface Boot {
  /** Where its ball is, how high over where it stood, and how steep its sole. */
  ball: Vector3;
  high: number;
  tips: number;
}

interface Scene {
  ahead: number;
  taps: number[];
  weapon?: string;
}

async function play(frame: (typeof BODY_FRAMES)[number], scene: Scene) {
  const stage = await fightStage({
    fps: FPS,
    weapon: scene.weapon ?? null,
    foes: [{ ahead: scene.ahead, right: 0 }],
    health: 1000,
    appearance: { ...DEFAULT_APPEARANCE, bodyFrame: frame },
  });
  const pictures: Boot[][] = [];
  const balls: Vector3[] = [];
  const ups: Vector3[] = [];
  for (let f = -FPS; f < (scene.taps.at(-1)! + 1.4) * FPS; f++) {
    const t = f / FPS;
    stage.input.touchAction(
      'attackLight',
      scene.taps.some((tap) => t >= tap && t < tap + 0.07),
    );
    stage.step();
    const { root } = stage.seen().find((s) => s.id === stage.me)!.view;
    if (f < 0) continue;
    root.updateWorldMatrix(true, true);
    const feet = SIDES.map((side) => root.getObjectByName(`Foot${side}`)!);
    if (balls.length === 0)
      for (const foot of feet) {
        // (Standing still it is flat.)
        const up = new Vector3(0, 1, 0).transformDirection(foot.matrixWorld.clone().invert());
        const ankle = foot.getWorldPosition(new Vector3());
        const toe = new Vector3(0, 1, 0).transformDirection(foot.matrixWorld).setY(0).normalize();
        ups.push(up);
        balls.push(
          foot.worldToLocal(ankle.addScaledVector(toe, BALL).setY(root.position.y + THICK)),
        );
      }
    pictures.push(
      feet.map((foot, i) => {
        const ball = foot.localToWorld(balls[i]!.clone());
        const up = ups[i]!.clone().transformDirection(foot.matrixWorld);
        const tips = (Math.acos(Math.min(1, up.y)) * 180) / Math.PI;
        return { ball, high: ball.y - root.position.y, tips };
      }),
    );
  }
  stage.dispose();
  return pictures;
}

describe.each(BODY_FRAMES)('the boots of a %s body with bare fists', (frame) => {
  it.each([
    ['a chain of three', { ahead: 1.3, taps: [0.4, 0.72, 1.05] }],
    ['one blow', { ahead: 1.3, taps: [0.4] }],
    ['a chain close to them', { ahead: 1, taps: [0.4, 0.72, 1.05] }],
    ['blow after blow', { ahead: 1.3, taps: [0.4, 0.72, 1.05, 1.5, 1.85] }],
  ])('%s: stay where they stand, and stand on their soles', async (_, scene) => {
    const pictures = await play(frame, scene);
    for (const [i, side] of SIDES.entries()) {
      let stood: Vector3 | null = null;
      let steps = 0;
      for (const [n, boots] of pictures.entries()) {
        const { ball, high, tips } = boots[i]!;
        expect(tips, `picture ${n}, ${side}: its sole`).toBeLessThan(TIPS);
        if (high > DOWN) {
          if (stood) steps++;
          stood = null;
          continue;
        }
        stood ??= ball;
        const went = Math.hypot(ball.x - stood.x, ball.z - stood.z);
        expect(went, `picture ${n}, ${side}: over the ground`).toBeLessThan(STAYS);
      }
      if (side === 'L') expect(steps, 'the front one steps').toBeGreaterThan(0);
    }
  });
});

// The last blow of a stick's chain comes with a stamp: the boot hung 24 cm up beside the other knee.
it.each(BODY_FRAMES)('a %s body with a stick stamps low', async (frame) => {
  const scene = { ahead: 1.3, taps: [0.4, 0.72, 1.05], weapon: 'item.stick' };
  const pictures = await play(frame, scene);
  for (const [i, side] of SIDES.entries())
    for (const [n, boots] of pictures.entries())
      expect(boots[i]!.high, `picture ${n}, ${side}: up (m)`).toBeLessThan(0.17);
});
