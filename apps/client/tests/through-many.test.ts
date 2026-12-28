import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';
import { fromSkin } from './fixtures/skin-depth';

/*
 * One swing through several bodies hurts each as the weapon gets to it (#310): the sim is through
 * them all in a tenth of a second, while the drawn weapon stops at the first. In a reviewed film the
 * club stood at the left one and the puff was on the right one.
 */
const RAD = Math.PI / 180;
const FPS = 30;
/**
 * Known gap (#407): an enemy that walks past during the swing ends up beside the player, further round than
 * the body twists. The weapon gets this far round (deg); only what lies beyond it is forgiven.
 */
const GETS_ROUND = 30;
/** The puff is on the body that is hit (m from its skin). It was up to 0.55, over its head. */
const IN_THE_AIR = 0.09;

interface Puff {
  readonly what: string;
  /** How far round the drawn weapon was from the body, at its nearest since the last frame (deg). */
  readonly round: number;
  /** How far to the side of the way the player faces that body was (deg). */
  readonly aside: number;
  /** ... and how far from the puff itself (m). */
  readonly off: number;
  /** How far the puff is from the skin of the one hit (m). */
  readonly air: number;
}

/** Every hit the player's swings show, on enemies standing at (degrees to the right, metres). */
async function puffs(at: readonly (readonly [number, number])[]): Promise<Puff[]> {
  const foes = at.map(([a, d]) => ({
    ahead: d * Math.cos(a * RAD),
    right: d * Math.sin(a * RAD),
  }));
  const stage = await fightStage({ foe: 'enemy.hollowed', foes, fps: FPS });
  const presenter = stage.presenter as unknown as {
    damaged(e: { sourceId: number; entityId: number }): void;
    flashAt(at: Vector3, ...rest: unknown[]): void;
  };
  const out: Puff[] = [];
  const last = [new Vector3(), new Vector3()] as const;
  const now = [new Vector3(), new Vector3()] as const;
  const a = new Vector3();
  const b = new Vector3();
  let on: number | null = null;
  let frame = 0;
  const me = () => stage.seen().find((s) => s.id === stage.me)!.view;
  const { damaged, flashAt } = presenter;
  presenter.damaged = (e) => {
    on = e.sourceId === stage.me ? e.entityId : null;
    damaged.call(presenter, e);
    on = null;
  };
  presenter.flashAt = (puff, ...rest) => {
    flashAt.call(presenter, puff, ...rest);
    if (on === null) return;
    const { character, root } = me();
    character!.weaponAt(0, now[0]);
    character!.weaponAt(1, now[1]);
    const { x, z } = root.position;
    const to = Math.atan2(puff.x - x, -(puff.z - z));
    const faces = to + root.rotation.y;
    const aside = Math.abs(Math.atan2(Math.sin(faces), Math.cos(faces))) / RAD;
    const hit = stage.seen().find((s) => s.id === on)!.view.character!;
    const air = fromSkin(puff, hit.body);
    let round = Infinity;
    let off = Infinity;
    for (let u = 0; u <= 1.001; u += 0.05) {
      a.lerpVectors(last[0], now[0], u);
      b.lerpVectors(last[1], now[1], u);
      for (let k = 0; k <= 1.001; k += 0.1) {
        const p = a.clone().lerp(b, k);
        off = Math.min(off, p.distanceTo(puff));
        const turn = Math.atan2(p.x - x, -(p.z - z)) - to;
        if (k > 0.3)
          round = Math.min(round, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / RAD);
      }
    }
    out.push({
      what: `frame ${frame}, ${character!.swing?.motion}, on ${on}`,
      round,
      aside,
      off,
      air,
    });
  };
  for (; frame < 5.5 * FPS; frame++) {
    stage.input.touchAction('jump', frame < 3);
    stage.input.touchAction('attackLight', frame >= 36 && frame % 9 < 2);
    const view = stage.seen().find((s) => s.id === stage.me)?.view.character;
    view?.weaponAt(0, last[0]);
    view?.weaponAt(1, last[1]);
    stage.step();
  }
  stage.dispose();
  return out;
}

// (Reads the bodies once, outside the first test's time.)
beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('a swing through several bodies', () => {
  it.each([
    [
      2,
      [
        [-35, 1.3],
        [35, 1.4],
      ],
    ],
    [
      2,
      [
        [-20, 1.4],
        [40, 1.2],
      ],
    ],
    [
      2,
      [
        [20, 1.4],
        [-40, 1.2],
      ],
    ],
    [
      3,
      [
        [0, 1.3],
        [-45, 1.4],
        [45, 1.4],
      ],
    ],
    [
      4,
      [
        [-15, 1.3],
        [15, 1.4],
        [-55, 1.4],
        [55, 1.4],
      ],
    ],
    [
      5,
      [
        [0, 1.2],
        [-30, 1.4],
        [30, 1.4],
        [-65, 1.3],
        [65, 1.3],
      ],
    ],
  ] as const)('shows each hit as the weapon gets there: %i of them, at %j', async (_, at) => {
    const seen = await puffs(at);
    expect(seen.length).toBeGreaterThan(7);
    for (const p of seen) {
      expect
        .soft(p.round, `${p.what}: degrees round (${p.aside.toFixed(0)} aside)`)
        .toBeLessThan(Math.max(15, p.aside - GETS_ROUND));
      expect.soft(p.off, `${p.what}: metres off`).toBeLessThan(0.85);
      expect.soft(p.air, `${p.what}: metres from its skin`).toBeLessThan(IN_THE_AIR);
    }
  });
});
