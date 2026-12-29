import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * Heads and chests stay apart (#372): whoever claws stoops over the player, and the player lunges
 * at them. In a reviewed film the two were one body with two heads.
 */
const FPS = 30;
/** Between the bones over the ground (m), in all but one frame in twenty: two heads and some air. */
const HEADS = 0.42;
const CHESTS = 0.5;
const FIGHTS = [
  {
    foe: 'enemy.bark-skin',
    foes: [
      { ahead: 1.35, right: 0 },
      { ahead: 0.4, right: 1.6 },
      { ahead: 0.4, right: -1.6 },
    ],
  },
  {
    foe: 'enemy.hollowed',
    foes: [
      { ahead: 2.4, right: 0 },
      { ahead: 2.6, right: 1.6 },
      { ahead: 2.6, right: -1.6 },
    ],
  },
];

beforeAll(async () => (await fightStage(FIGHTS[0]!)).dispose());

describe('head and chest of an attacker', () => {
  it.each(FIGHTS)('stay off the player: $foe', async ({ foe, foes }) => {
    const stage = await fightStage({ foe, foes });
    const taps = [0.6, 1, 1.4, 3.2, 3.6, 4];
    const heads: number[] = [];
    const chests: number[] = [];
    const [a, b] = [new Vector3(), new Vector3()];
    for (let f = -FPS; f < 6 * FPS; f++) {
      if (f === -FPS) stage.input.touchAction('jump', true);
      if (f === -FPS + 2) stage.input.touchAction('jump', false);
      const at = (t: number) => Math.round(t * FPS);
      if (taps.some((t) => at(t) === f)) stage.input.touchAction('attackLight', true);
      if (taps.some((t) => at(t) === f - 2)) stage.input.touchAction('attackLight', false);
      stage.step();
      const seen = stage.seen();
      const me = seen.find((s) => s.id === stage.me);
      if (f < 0 || !me) continue;
      if (me.action === 'DEFEATED') break;
      let [head, chest] = [Infinity, Infinity];
      for (const s of seen) {
        if (s.kind !== 'ENEMY' || s.action === 'DEFEATED') continue;
        const them = s.view.character!;
        const flat = () => Math.hypot(a.x - b.x, a.z - b.z);
        if (them.headAt(a) && me.view.character!.headAt(b)) head = Math.min(head, flat());
        if (them.chestAt(a) && me.view.character!.chestAt(b)) chest = Math.min(chest, flat());
      }
      heads.push(head);
      chests.push(chest);
    }
    stage.dispose();
    const twentieth = (v: number[]) => [...v].sort((x, y) => x - y)[Math.floor(v.length / 20)]!;
    expect(heads.length).toBeGreaterThan(60);
    expect(twentieth(heads), 'heads (m)').toBeGreaterThan(HEADS);
    expect(twentieth(chests), 'chests (m)').toBeGreaterThan(CHESTS);
  });
});
