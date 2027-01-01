/**
 * Every blow that lands moves whoever it hits (#310). A single fist hardly did: seen from behind on a
 * phone the enemy stood there with a mark on its chest. Head and shoulders go at once, a foot has to
 * catch it, a stick does it more than a fist, and the last blow of a chain most of all.
 */
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** So long after each blow it is followed (pictures): half a second. */
const FOLLOWED = 16;
const AT_ONCE = 3;
const BONES = ['Head', 'UpperArmL', 'UpperArmR', 'FootL', 'FootR'] as const;

/** How far head, farther shoulder and farther foot get over the ground (m), and the head at once. */
interface Moved {
  head: number;
  shoulder: number;
  foot: number;
  atOnce: number;
}

async function play(weapon: 'fist' | 'stick', every: number, blows = 3): Promise<Moved[]> {
  const stage = await fightStage({
    fps: FPS,
    foes: [{ ahead: 1.3, right: 0 }],
    health: 1000,
    ...(weapon === 'fist' ? { weapon: null } : {}),
  });
  const taps = Array.from({ length: blows }, (_, i) => 0.4 + i * every);
  const moved: Moved[] = [];
  let from: Vector3[] | null = null;
  let before: Vector3[] | null = null;
  let since = 0;
  let struck = false;
  for (let f = -FPS; f < (taps.at(-1)! + 1.2) * FPS; f++) {
    const t = f / FPS;
    stage.input.touchAction(
      'attackLight',
      taps.some((at) => t >= at && t < at + 0.07),
    );
    stage.step();
    const seen = stage.seen();
    const me = seen.find((s) => s.id === stage.me)!.view;
    const them = seen.find((s) => s.id !== stage.me)!.view;
    them.root.updateWorldMatrix(true, true);
    const now = BONES.map((n) =>
      them.root.getObjectByName(n)!.getWorldPosition(new Vector3()).setY(0),
    );
    const phase = me.character!.swing?.phase ?? 9;
    const strikes = phase >= 1 && phase < 1.5;
    if (strikes && !struck) {
      moved.push({ head: 0, shoulder: 0, foot: 0, atOnce: 0 });
      from = before;
      since = 0;
    }
    struck = strikes;
    if (from && since < FOLLOWED) {
      const [head, left, right, footL, footR] = now.map((p, i) => p.distanceTo(from![i]!));
      const m = moved.at(-1)!;
      m.head = Math.max(m.head, head!);
      m.shoulder = Math.max(m.shoulder, left!, right!);
      m.foot = Math.max(m.foot, footL!, footR!);
      if (since < AT_ONCE) m.atOnce = m.head;
      since++;
    }
    before = now;
  }
  stage.dispose();
  return moved;
}

describe('a blow that lands moves them', () => {
  let fist: Moved[] = [];
  let stick: Moved[] = [];
  beforeAll(async () => {
    fist = await play('fist', 0.32);
    stick = await play('stick', 0.47);
  });

  it('a single fist', async () => {
    const [one] = await play('fist', 0.32, 1);
    expect(one!.head, 'head').toBeGreaterThan(0.25);
    expect(one!.shoulder, 'shoulder').toBeGreaterThan(0.3);
    expect(one!.foot, 'foot').toBeGreaterThan(0.2);
  });

  it('each one of a chain, at once', () => {
    expect(fist).toHaveLength(3);
    expect(stick).toHaveLength(3);
    for (const m of [...fist, ...stick]) {
      expect(m.head, 'head').toBeGreaterThan(0.25);
      expect(m.shoulder, 'shoulder').toBeGreaterThan(0.3);
      expect(m.foot, 'foot').toBeGreaterThan(0.2);
      expect(m.atOnce, `head after ${AT_ONCE} pictures`).toBeGreaterThan(0.1);
    }
  });

  it('a stick more than a fist, and the last most of all', () => {
    for (let i = 0; i < 3; i++) expect(stick[i]!.head).toBeGreaterThan(fist[i]!.head * 1.2);
    for (const chain of [fist, stick])
      for (const m of chain.slice(0, 2)) expect(chain[2]!.head).toBeGreaterThan(m.head * 1.3);
  });
});
