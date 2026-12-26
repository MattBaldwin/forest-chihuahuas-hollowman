import { DEFAULT_APPEARANCE } from '@fch/protocol';
import { Quaternion, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { PlayerView } from '../src/characters/player-view';
import { loadRealRig } from './fixtures/real-rig';

/**
 * A body struck again while it still reels from the blow before (#310): it goes on from the pose it
 * is in. In a film the hips and the whole upper body sprang upright in one frame, and the club
 * flipped over twice as its owner came out of a stagger with somebody close.
 */
const FPS = 30;
const TURNED = ['Hips', 'Chest', 'Head'];
const DEGREES = 180 / Math.PI;

/** The furthest hips, chest or head turn, and the club, in a frame of 1/30 s (degrees). */
async function worst(after: number, bearing: number, heavy: boolean, close: boolean) {
  const view = new PlayerView({
    MASCULINE: await loadRealRig('MASCULINE'),
    FEMININE: await loadRealRig('FEMININE'),
  });
  view.setAppearance(DEFAULT_APPEARANCE);
  const character = view.character!;
  character.setWeaponLength(0.61);
  view.groundAt = () => 0;
  if (close) view.bodiesNear = () => [{ x: 0.1, z: -0.95 }];
  const most = { body: 0, club: 0 };
  const last = new Map<string, Quaternion>();
  const lastClub = new Vector3();
  const base = new Vector3();
  const tip = new Vector3();
  for (let f = -40; f < 45; f++) {
    if (f === 0) {
      character.struck(0, 1, 1, -1);
      if (heavy) character.stumble();
    }
    if (f === after) character.struck(Math.sin(bearing), Math.cos(bearing), 0.8, 1);
    const reels = heavy && f >= 0 && f < 14;
    view.update({ mode: 'IDLE', speed: 0, vy: 0, action: reels ? 'STAGGER' : 'NONE' }, 1 / FPS);
    view.root.updateMatrixWorld(true);
    for (const name of TURNED) {
      const now = character.body.getObjectByName(name)!.getWorldQuaternion(new Quaternion());
      if (f >= 0) most.body = Math.max(most.body, last.get(name)!.angleTo(now) * DEGREES);
      last.set(name, now);
    }
    character.weaponAt(0, base);
    character.weaponAt(1, tip);
    tip.sub(base).normalize();
    if (f >= 0) most.club = Math.max(most.club, tip.angleTo(lastClub) * DEGREES);
    lastClub.copy(tip);
  }
  view.dispose();
  return most;
}

// The bodies are read once, before the clock of the first test starts.
beforeAll(async () => void (await worst(0, 0, false, false)));

describe('struck again while still reeling', () => {
  it.each([false, true])('goes on from the pose it is in (staggered: %s)', async (heavy) => {
    const seen = { body: 0, club: 0 };
    for (const after of [2, 4, 7, 11, 16, 22])
      for (const bearing of [0, Math.PI / 2, Math.PI, -Math.PI / 2])
        for (const close of [false, true]) {
          const w = await worst(after, bearing, heavy, close);
          seen.body = Math.max(seen.body, w.body);
          seen.club = Math.max(seen.club, w.club);
        }
    expect(seen.body).toBeLessThan(40);
    expect(seen.club).toBeLessThan(45);
  });
});

/** A forehand broken off `at` frames in by a blow that staggers for `reels` frames, somebody close. */
async function brokenOff(at: number, reels: number) {
  const view = new PlayerView({
    MASCULINE: await loadRealRig('MASCULINE'),
    FEMININE: await loadRealRig('FEMININE'),
  });
  view.setAppearance(DEFAULT_APPEARANCE);
  const character = view.character!;
  character.setWeaponLength(0.61);
  view.groundAt = () => 0;
  view.bodiesNear = () => [{ x: 0.2, z: -0.95 }];
  const base = new Vector3();
  const tip = new Vector3();
  const last = new Vector3();
  let before = 0;
  let sudden = 0;
  for (let f = -30; f < 40; f++) {
    if (f === 0)
      character.startSwing({
        motion: 'forehand',
        windup: 0.15,
        active: 0.1,
        recovery: 0.3,
        elapsed: 0,
        id: 1,
        early: false,
        strike: { active: 2, arc: 1.5, sweep: 1, reach: 1.4, hitRadius: 0.2 },
      });
    if (f === at) {
      character.struck(0, 1, 1, -1);
      character.stumble();
      character.hitStop(90);
    }
    const action = f < 0 ? 'NONE' : f < at ? 'LIGHT_ATTACK' : f < at + reels ? 'STAGGER' : 'NONE';
    view.update({ mode: 'IDLE', speed: 0, vy: 0, action }, 1 / FPS);
    view.root.updateMatrixWorld(true);
    character.weaponAt(0, base);
    character.weaponAt(1, tip);
    tip.sub(base).normalize();
    const turned = tip.angleTo(last) * DEGREES;
    if (f > at) sudden = Math.max(sudden, turned - before);
    before = turned;
    last.copy(tip);
  }
  view.dispose();
  return sudden;
}

it('brings the club down beside somebody close without a jerk as the stagger ends', async () => {
  for (const at of [7, 9, 11, 13])
    for (const reels of [4, 5, 6, 7])
      expect(await brokenOff(at, reels), `${at}, ${reels}`).toBeLessThan(32);
});
