import { loadGameContent, MovesetType, movesetMove } from '@fch/content';
import { BODY_FRAMES } from '@fch/protocol';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/* On the move a held club has weight (#310): it neither pumps with the arms nor whips back. */

const DEG = 180 / Math.PI;
const club = loadGameContent()
  .all(MovesetType)
  .find((m) => (m.id as string) === 'moveset.club')!;

describe.each(BODY_FRAMES)('a club on the move, %s body', (frame) => {
  /** Where it points in every 30 fps frame, from a blow `at` (s) on, or just running. */
  async function points(speed: number, at: number | null) {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(
      PLAYER_RIGS[frame],
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
      rig.swings,
    );
    view.setWeaponLength(0.61);
    const m = movesetMove(club, 'LIGHT', 0);
    const [windup, active, recovery] = [m.windupMs / 1000, m.activeMs / 1000, m.recoveryMs / 1000];
    const out: { t: number; dir: Vector3 }[] = [];
    const grip = new Vector3();
    for (let f = 0; f < 60 * 3; f++) {
      const t = f / 60 - (at ?? 1);
      const on = at !== null && t >= 0 && t < windup + active + recovery;
      const strike = { active: 2, arc: 1.57, sweep: -1 as const, reach: 1.4, hitRadius: 0.2 };
      const swing = on
        ? { motion: m.motion!, windup, active, recovery, elapsed: t, id: 1, early: false, strike }
        : null;
      const action = on ? 'LIGHT_ATTACK' : 'NONE';
      view.update({ mode: 'WALK', vy: 0, heading: 0, speed, swing, action }, 1 / 60);
      view.root.updateMatrixWorld(true);
      if (f % 2) continue;
      const dir = new Vector3();
      view.weaponAt(0, grip);
      view.weaponAt(1, dir);
      out.push({ t, dir: dir.sub(grip).normalize() });
    }
    view.dispose();
    return { out: out.filter((p) => p.t > 0), struck: windup + active };
  }

  it.each([1.4, 2.5, 3.6, 5.5])('stays nearly level through every stride at %f m/s', async (v) => {
    const { out } = await points(v, null);
    const tilt = out.map((p) => Math.asin(p.dir.y) * DEG);
    expect(Math.max(...tilt) - Math.min(...tilt)).toBeLessThan(45);
  });

  it.each([1.4, 3.6, 5.5])('comes back from a blow over several frames at %f m/s', async (v) => {
    for (const at of [1, 1.1, 1.2, 1.3]) {
      const { out, struck } = await points(v, at);
      const after = out.filter((p) => p.t > struck + 0.05);
      const turns = after.slice(1).map((p, i) => p.dir.angleTo(after[i]!.dir) * DEG);
      expect(Math.max(...turns), `the furthest in a frame (degrees), blow at ${at}`).toBeLessThan(
        36,
      );
    }
  });
});
