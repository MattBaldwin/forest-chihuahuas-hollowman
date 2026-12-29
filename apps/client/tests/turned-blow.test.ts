import { wrapAngle } from '@fch/shared';
import { DEFAULT_APPEARANCE } from '@fch/protocol';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import type { SwingDrive } from '../src/characters/swing-layer';
import { loadRealRig } from './fixtures/real-rig';

/*
 * A blow at somebody to the side or behind turns the body to them in some 0.2 s, and the feet go
 * there first (#310). They were set down for the way it still faced, and it turned over them: the
 * splits, with a leg nearly level ("the ugliest pose in either version"). Every light blow, from a
 * chain and from guard, all the way round.
 */
const FPS = 60;
const D = Math.PI / 180;
/** The feet are never further from one another than this (m). */
const APART = 0.97;
/** As it lands one foot stands at least this far towards whom it strikes (m) ... */
const TOWARDS = 0.25;
/** ... and neither further than this to the side of that (m): a leg out there is the splits. */
const ASIDE = 0.4;
/** No foot is further than this from under the hips (m). */
const REACHES = 0.62;

const strike = { active: 2, arc: 1.6, sweep: 1, reach: 1.6, hitRadius: 0.2 } as const;
const FIRST = { motion: 'forehand', windup: 0.2, active: 0.1, recovery: 0.3, strike };
const BLOWS = [
  FIRST,
  { ...FIRST, motion: 'backhand', windup: 0.15 },
  { ...FIRST, motion: 'overhead', windup: 0.25, recovery: 0.35 },
];
const ANGLES = Array.from({ length: 12 }, (_, i) => i * 30 - 180);

async function turned(blow: typeof FIRST, gap: number, by: number) {
  const rig = await loadRealRig('MASCULINE');
  const view = new CharacterView(
    PLAYER_RIGS.MASCULINE,
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
    rig.swings,
  );
  view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: 'MASCULINE' });
  view.setWeaponLength(0.61);
  let to = 0;
  const { root } = view;
  view.swingAim = () => ({ distance: 1.3, bearing: wrapAngle(to - root.rotation.y), after: 0 });
  const starts = [0.5, 0.5 + gap];
  const worst = { apart: 0, reaches: 0, towards: Number.NaN, aside: 0 };
  const place = (name: string) =>
    view.body.getObjectByName(name)!.getWorldPosition(new Vector3()).setY(0);
  for (let f = 0; f < (starts[1]! + 0.8) * FPS; f++) {
    const t = f / FPS;
    let swing: SwingDrive | null = null;
    [FIRST, blow].forEach((b, id) => {
      const elapsed = t - starts[id]!;
      if (elapsed < 0 || elapsed >= b.windup + b.active + b.recovery) return;
      if (id === 1) to = by * D;
      swing = { ...b, elapsed, id, early: false };
      if (elapsed < 1 / FPS) {
        view.confirmSwing();
        view.expectHit();
      }
      if (elapsed >= b.windup && elapsed < b.windup + 1 / FPS) view.landSwing();
    });
    // As `LocalPrediction` turns it.
    const off = wrapAngle(to - root.rotation.y);
    const most = Math.max(11, Math.abs(off) / 0.075) / FPS;
    root.rotation.y += Math.max(-most, Math.min(most, off));
    if (swing) (swing as SwingDrive).turns = wrapAngle(to - root.rotation.y);
    const action = swing ? 'LIGHT_ATTACK' : 'NONE';
    view.update({ mode: 'WALK', speed: 0, vy: 0, action, swing }, 1 / FPS);
    root.updateMatrixWorld(true);
    if (t < starts[1]!) continue;
    const feet = ['FootL', 'FootR'].map(place);
    const hips = place('Hips');
    worst.apart = Math.max(worst.apart, feet[0]!.distanceTo(feet[1]!));
    worst.reaches = Math.max(worst.reaches, ...feet.map((p) => p.distanceTo(hips)));
    if (Number.isNaN(worst.towards) && (view.swing?.phase ?? 9) >= 1) {
      const way = new Vector3(-Math.sin(to), 0, -Math.cos(to));
      worst.towards = Math.max(...feet.map((p) => p.sub(hips).dot(way)));
      worst.aside = Math.max(...feet.map((p) => Math.abs(p.x * way.z - p.z * way.x)));
    }
  }
  view.dispose();
  return worst;
}

for (const [from, gap] of [
  ['a chain', 0.4],
  ['guard', 1.3],
] as const)
  describe.each(BLOWS)(`from ${from}, a $motion`, (blow) => {
    it.each(ANGLES)('%i degrees round steps there', async (by) => {
      const { apart, reaches, towards, aside } = await turned(blow, gap, by);
      expect(apart, 'foot from foot').toBeLessThan(APART);
      expect(reaches, 'a foot from the hips').toBeLessThan(REACHES);
      expect(towards, 'the foot ahead').toBeGreaterThan(TOWARDS);
      expect(aside, 'a foot off to the side').toBeLessThan(ASIDE);
    });
  });
