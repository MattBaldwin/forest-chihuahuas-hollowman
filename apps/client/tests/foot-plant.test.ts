import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * No foot slides out of a blow (#310). Struck in the middle of its own swing, or running on out of a
 * stagger, an enemy's foot was dragged along the ground, up to 43 cm in one frame.
 */
const FPS = 30;
/** An ankle no higher than this over the ground stands on it (m, a person's size)... */
const LOW = 0.03;
/** ... and then moves no further than this in a frame (m). */
const MOST = 0.03;
/** How long after a blow (frames). */
const AFTER = 18;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

const ONE = [{ ahead: 1.6, right: 0 }];
const THREE = [
  { ahead: 1.6, right: 0 },
  { ahead: 1.8, right: 1.2 },
  { ahead: 1.8, right: -1.2 },
];

describe.each([
  ['one Hollowed', 'enemy.hollowed', ONE],
  ['three Hollowed', 'enemy.hollowed', THREE],
  ['three Rattlers', 'enemy.rattler', THREE],
] as const)('%s, struck and striking', (_name, foe, foes) => {
  it.each([0, 2, 4, 7, 10, 11, 12, 15])(
    'blows %i frames later: a standing foot stays',
    async (late) => {
      const stage = await fightStage({ foe, foes: [...foes], fps: FPS });
      const taps = [40, 52, 64, 90, 102, 114, 140, 152].map((f) => f + late);
      const struck = new Map<number, number>();
      let frame = 0;
      stage.session.onEvents((events) => {
        for (const e of events) if (e.type === 'ENTITY_DAMAGED') struck.set(e.entityId, frame);
      });
      const last = new Map<string, Vector3>();
      const slides: string[] = [];
      let stood = 0;
      for (let f = -FPS; f < 208; f++) {
        frame = f;
        if (f === -FPS) stage.input.touchAction('jump', true);
        if (f === 2 - FPS) stage.input.touchAction('jump', false);
        if (taps.includes(f)) stage.input.touchAction('attackLight', true);
        if (taps.includes(f - 2)) stage.input.touchAction('attackLight', false);
        stage.step();
        for (const s of stage.seen()) {
          const { root } = s.view;
          for (const foot of ['FootL', 'FootR']) {
            const at = s.view
              .character!.body.getObjectByName(foot)!
              .getWorldPosition(new Vector3());
            const was = last.get(`${s.id} ${foot}`);
            last.set(`${s.id} ${foot}`, at);
            const since = f - (struck.get(s.id) ?? -999);
            if (!was || f < 5 || since > AFTER || s.action === 'DEFEATED') continue;
            const low = LOW * root.scale.y;
            if (at.y > low || was.y > low) continue;
            stood++;
            const by = Math.hypot(at.x - was.x, at.z - was.z);
            if (by > MOST)
              slides.push(`${s.kind} ${s.id} ${foot} frame ${f}, ${s.action}: ${by.toFixed(3)} m`);
          }
        }
      }
      stage.dispose();
      expect(stood).toBeGreaterThan(20);
      expect(slides).toEqual([]);
    },
  );
});
