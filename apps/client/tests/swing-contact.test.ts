import { clubChain } from './fixtures/club-chain';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES, TICK_MS } from '@fch/protocol';
import { DEFAULT_CHARACTER } from '@fch/sim';
import { Vector3 } from 'three';
import { CharacterView } from '../src/characters/character-view';
import { WEAPON_RADIUS, weaponGap } from '../src/characters/contact';
import { PLAYER_RIGS } from '../src/characters/rigs';
import type { SwingDrive } from '../src/characters/swing-layer';
import { aimStrike } from '../src/combat-fx/swing-aim';
import { loadRealRig } from './fixtures/real-rig';

/*
 * What you see is what hits (#310): on the frame of the tick the sim lands a blow, the drawn weapon
 * is on the target's body. Measured on the real bodies through the whole view, at every distance a
 * blow can land from: touching, in between, and the last centimetres of the strike's reach.
 */

const STICK = 0.61;
/** From the middle of one body to the other: capsules touching, and the edge of the stick's reach. */
const DISTANCES = [0.72, 0.9, 1.1, 1.35, 1.6, 1.74, 1.8, 1.93];
const TICK = TICK_MS / 1000;

async function body(frame: (typeof BODY_FRAMES)[number]) {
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
  return view;
}

const base = new Vector3();
const tip = new Vector3();
const hips = new Vector3();
/** The gap between the drawn weapon and a body `ahead` of the view (which faces -Z). */
function gap(view: CharacterView, ahead: number): number {
  view.weaponAt(0, base);
  view.weaponAt(1, tip);
  const d = tip.clone().sub(base).normalize();
  return weaponGap(
    { x: -base.x, y: base.y, z: -base.z, dx: -d.x, dy: d.y, dz: -d.z },
    STICK,
    ahead,
  );
}

describe.each(BODY_FRAMES)('a blow lands where it is drawn, on the %s body (#310)', (frame) => {
  // On the move the legs are the walk's, which gets the body there less exactly than a lunge does.
  for (const [speed, most] of [
    [0, 0.05],
    [1.44, 0.13],
  ] as const)
    for (const [ahead, fps] of DISTANCES.flatMap((d) => [[d, 60] as const, [d, 30] as const]))
      it(`the whole chain at ${ahead} m, ${speed} m/s, ${fps} fps`, async () => {
        const view = await body(frame);
        view.swingAim = (strike) =>
          aimStrike(strike, view.root.position, 0, [new Vector3(0, 0, -ahead)]);
        let t = 0;
        const idle = { mode: speed ? 'WALK' : 'IDLE', speed, vy: 0 } as const;
        const frameOf = (swing: SwingDrive | null) => {
          view.update({ ...idle, action: swing ? 'LIGHT_ATTACK' : 'NONE', swing }, 1 / fps);
          view.root.updateMatrixWorld(true);
          // The body stays in one piece, whatever carries it into the blow.
          const thigh = view.body.getObjectByName('UpperLegL')!.getWorldPosition(tip);
          const waist = view.body.getObjectByName('Hips')!.getWorldPosition(base);
          expect(thigh.distanceTo(waist), `thigh to hips at ${t.toFixed(2)} s`).toBeLessThan(0.3);
          t += 1 / fps;
        };
        while (t < 0.3) frameOf(null);
        for (const [id, attack] of clubChain().entries()) {
          const windup = attack.windup * TICK;
          const active = attack.active * TICK;
          const recovery = attack.recovery * TICK;
          const chainAt = windup + active + (attack.chainAfter ?? attack.recovery) * TICK;
          // A move that covers less than the weapon's reach misses from further off (`reachLess`).
          const hits = ahead <= attack.reach + attack.hitRadius + DEFAULT_CHARACTER.radius;
          let elapsed = 0;
          let landed = false;
          while (elapsed < chainAt) {
            // The authority's word is there on the tick that hits.
            if (hits && elapsed >= windup) view.expectHit();
            frameOf({
              motion: attack.motion!,
              windup,
              active,
              recovery,
              elapsed,
              id,
              early: false,
              strike: attack,
            });
            // The first frame the blow is shown on: the weapon has arrived, not before and not past.
            if (hits && !landed && elapsed >= windup && !view.striking) {
              landed = true;
              const off = gap(view, ahead);
              const where = `${attack.motion} at ${ahead} m, ${((elapsed - windup) * 1000).toFixed(0)} ms after the tick`;
              expect(elapsed - windup, where).toBeLessThan(2 / fps + 1e-6);
              expect(Math.abs(off), `gap (m), ${where}`).toBeLessThan(most);
              // The attacker is on their own side of the target, not standing in it.
              view.body.getObjectByName('Hips')!.getWorldPosition(hips);
              expect(-hips.z, `hips ahead (m), ${where}`).toBeLessThan(ahead - 0.3);
              view.landSwing();
            }
            elapsed += 1 / fps;
          }
          if (hits) expect(landed, `${attack.motion} landed`).toBe(true);
        }
        view.dispose();
      });
});

it('a weapon and a body that just touch have no gap', () => {
  const w = { x: 0, y: 1.2, z: 0.3, dx: 0, dy: 0, dz: 1 };
  expect(weaponGap(w, 0.6, 0.9 + 0.16 + WEAPON_RADIUS)).toBeCloseTo(0, 2);
});
