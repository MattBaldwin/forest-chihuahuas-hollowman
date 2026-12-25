import { loadGameContent, MovesetType, movesetMove } from '@fch/content';
import { BODY_FRAMES } from '@fch/protocol';
import { DEFAULT_COMBAT, dodgeTravelled } from '@fch/sim';
import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { DODGE_TRAVEL } from '../src/characters/dodge-travel';
import { PLAYER_RIGS } from '../src/characters/rigs';
import type { SwingDrive } from '../src/characters/swing-layer';
import { loadRealRig } from './fixtures/real-rig';

/* A dodge cuts a swing at any moment without the weapon whirling round (#310). */

const DEG = 180 / Math.PI;
/** The furthest the stick turns in a 60 Hz frame once the dodge has begun (degrees), as outside any strike. */
const LIMIT = 42;
const club = loadGameContent()
  .all(MovesetType)
  .find((m) => (m.id as string) === 'moveset.club')!;

describe.each(BODY_FRAMES)('a dodge out of a swing, %s body', (frame) => {
  it.each([0, 1, 2])('blow %i: the stick keeps flowing', async (step) => {
    const rig = await loadRealRig(frame);
    const m = movesetMove(club, 'LIGHT', step);
    const [windup, active, recovery] = [m.windupMs / 1000, m.activeMs / 1000, m.recoveryMs / 1000];
    const view = new CharacterView(
      PLAYER_RIGS[frame],
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
      rig.swings,
    );
    view.dodgeTravel = DODGE_TRAVEL;
    view.setWeaponLength(0.61);
    const holder = new Group();
    holder.add(view.root);
    let id = 0;
    let worst = { turn: 0, where: '' };
    for (const heading of [Math.PI, Math.PI / 2, -Math.PI / 2, 0])
      // The sim lets one go from the end of the strike's active ticks on.
      for (
        let cut = Math.ceil((windup + active + (m.dodgeAfterMs ?? 0) / 1000) * 60);
        cut < (windup + active + recovery) * 60 + 6;
        cut += 2
      ) {
        const way = new Vector3(-Math.sin(heading), 0, -Math.cos(heading));
        const [grip, dir, was] = [new Vector3(), new Vector3(), new Vector3()];
        holder.position.set(0, 0, 0);
        id++;
        // Long enough at rest for the last one to be over.
        for (let f = -20; f < cut + 40; f++) {
          const elapsed = f / 60;
          const gone = (f - cut) / 60;
          const dodging = gone >= 0 && gone < DEFAULT_COMBAT.dodgeMs / 1000;
          const on = f >= 0 && gone < 0 && elapsed < windup + active + recovery;
          const swing: SwingDrive | null = on
            ? {
                ...{ motion: m.motion!, windup, active, recovery, elapsed, id, early: false },
                strike: { active: 2, arc: 1.57, sweep: -1, reach: 1.4, hitRadius: 0.2 },
              }
            : null;
          if (gone > 0)
            holder.position
              .copy(way)
              .multiplyScalar(
                DEFAULT_COMBAT.dodgeSpeed * (DEFAULT_COMBAT.dodgeMs / 1000) * dodgeTravelled(gone),
              );
          view.update(
            {
              ...{ mode: dodging ? 'WALK' : 'IDLE', vy: 0, swing, heading },
              speed: dodging ? DEFAULT_COMBAT.dodgeSpeed : 0,
              action: on ? 'LIGHT_ATTACK' : dodging ? 'DODGE' : 'NONE',
            },
            1 / 60,
          );
          holder.updateMatrixWorld(true);
          view.weaponAt(0, grip);
          view.weaponAt(1, dir);
          dir.sub(grip).normalize();
          const turn = dir.angleTo(was) * DEG;
          // The strike itself is quicker, and its speed runs out over the first frames.
          if (gone > 2.5 / 60 && turn > worst.turn)
            worst = {
              turn,
              where: `cut at ${cut}, ${f - cut} frames on, heading ${heading.toFixed(1)}`,
            };
          was.copy(dir);
        }
      }
    view.dispose();
    expect(worst.turn, worst.where).toBeLessThan(LIMIT);
  });
});
