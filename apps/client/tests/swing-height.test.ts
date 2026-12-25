import { clubChain } from './fixtures/club-chain';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES, TICK_MS } from '@fch/protocol';
import { Vector3 } from 'three';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { aimStrike, type AimTarget } from '../src/combat-fx/swing-aim';
import { loadRealRig } from './fixtures/real-rig';

/*
 * The sim strikes a target a shoulder-high swing cannot touch at the target's own height (#330).
 * The drawn weapon goes there too (#310), and nowhere else for everybody else.
 */

const STICK = 0.61;
const TICK = TICK_MS / 1000;

/** Where the weapon's landing part is (m up, m ahead) as each blow of the chain lands. */
async function landings(frame: (typeof BODY_FRAMES)[number], target: AimTarget) {
  const rig = await loadRealRig(frame);
  const view = new CharacterView(
    PLAYER_RIGS[frame],
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
    rig.swings,
  );
  view.setWeaponLength(STICK);
  view.swingAim = (strike) => aimStrike(strike, view.root.position, 0, [target]);
  const out: { motion: string; up: number; ahead: number; height: number | undefined }[] = [];
  const p = new Vector3();
  const idle = { mode: 'IDLE', speed: 0, vy: 0 } as const;
  for (let t = 0; t < 0.3; t += 1 / 60)
    view.update({ ...idle, action: 'NONE', swing: null }, 1 / 60);
  for (const [id, attack] of clubChain().entries()) {
    const windup = attack.windup * TICK;
    const chainAt = windup + (attack.active + (attack.chainAfter ?? attack.recovery)) * TICK;
    let landed = false;
    for (let elapsed = 0; elapsed < chainAt; elapsed += 1 / 60) {
      if (elapsed >= windup) view.expectHit();
      view.update(
        {
          ...idle,
          action: 'LIGHT_ATTACK',
          swing: {
            motion: attack.motion!,
            windup,
            active: attack.active * TICK,
            recovery: attack.recovery * TICK,
            elapsed,
            id,
            early: false,
            strike: attack,
          },
        },
        1 / 60,
      );
      if (landed || elapsed < windup || view.striking) continue;
      landed = true;
      view.root.updateMatrixWorld(true);
      view.weaponAt(0.9, p);
      const height = aimStrike(attack, view.root.position, 0, [target])?.height;
      out.push({ motion: attack.motion!, up: p.y, ahead: -p.z, height });
      view.landSwing();
    }
  }
  view.dispose();
  return out;
}

describe.each(BODY_FRAMES)('a swing goes where the sim strikes, on the %s body (#310)', (frame) => {
  it.each([
    ['a dog', 0.55, 0.25, 0],
    ['something waist high', 0.9, 0.35, 0],
    ['someone a step below', 1.8, 0.35, -1.4],
  ])('%s', async (_, height, radius, y) => {
    for (const ahead of [0.9, 1.2, 1.5]) {
      const all = await landings(frame, { x: 0, y, z: -ahead, radius, height });
      expect(all, `${ahead} m`).toHaveLength(3);
      for (const hit of all) {
        const where = `${hit.motion} at ${ahead} m: ${JSON.stringify(hit)}`;
        expect(hit.height, where).toBeDefined();
        expect(Math.abs(hit.up - hit.height!), where).toBeLessThan(0.08);
        expect(Math.abs(hit.ahead - ahead), where).toBeLessThan(radius + 0.05);
      }
    }
  });

  it('a player-sized target is struck exactly as before, and a 2.6 m one at the shoulder too', async () => {
    const usual = await landings(frame, { x: 0, y: 0, z: -1.2 });
    const sized = await landings(frame, { x: 0, y: 0, z: -1.2, radius: 0.35, height: 1.8 });
    expect(sized.map((s) => s.height)).toEqual([undefined, undefined, undefined]);
    sized.forEach((s, i) => expect(s.up).toBeCloseTo(usual[i]!.up, 3));
    const tall = await landings(frame, { x: 0, y: 0, z: -1.35, radius: 0.5, height: 2.6 });
    expect(tall).toHaveLength(3);
    expect(tall.map((s) => s.height)).toEqual([undefined, undefined, undefined]);
  });
});
