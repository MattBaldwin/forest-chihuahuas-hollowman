import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from '../src/sim';
import { loadGameContent } from '@fch/content';
import { FLAT_GROUND } from '../src/physics/static-world';

const CONTENT = loadGameContent();

/**
 * #337: a player hears, privately, the moment they become too tired to act and the moment they
 * recover (`EXHAUSTION_CHANGED`), so the HUD can say so without guessing a rule.
 */
describe('EXHAUSTION_CHANGED', () => {
  const setup = () => {
    const sim = createSim({
      seed: 'tired',
      mode: 'MULTIPLAYER',
      content: CONTENT,
      staticWorld: FLAT_GROUND,
    });
    sim.addPlayer('ana', { displayName: 'Ana' });
    sim.addPlayer('bo', { displayName: 'Bo' });
    sim.events.drain();
    let seq = 0;
    /** Run up to `ticks`, stopping after the first tick that told anything (with `untilTold`). */
    const run = (ticks: number, buttons: number, moveY = 1, untilTold = false) => {
      const out: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) {
        if (untilTold && out.some((e) => e.type === 'EXHAUSTION_CHANGED')) break;
        seq++;
        sim.applyInput('ana', {
          seq,
          tick: sim.tick + 1,
          moveX: 0,
          moveY,
          yaw: 0,
          pitch: 0,
          buttons,
        });
        sim.tickOnce();
        out.push(...sim.events.drain());
      }
      return out.filter((e) => e.type === 'EXHAUSTION_CHANGED');
    };
    return { sim, run };
  };

  it('tells only the tired player, once each way, as their stamina runs dry and refills', () => {
    const { sim, run } = setup();
    const ana = sim.playerEntity('ana');
    // Sprint until dry (a few seconds at most), then rest until it refills.
    const tired = run(20 * 60, INPUT_BUTTON.SPRINT, 1, true);
    expect(tired).toHaveLength(1);
    expect(tired[0]).toMatchObject({ entityId: ana, exhausted: true, audience: 'ana' });
    expect(sim.getPlayerMotion('ana')!.exhausted).toBe(true);
    const rested = run(20 * 30, 0, 0, true);
    expect(rested).toHaveLength(1);
    expect(rested[0]).toMatchObject({ entityId: ana, exhausted: false, audience: 'ana' });
    expect(sim.getPlayerMotion('ana')!.exhausted).toBe(false);
    // Resting on says nothing more.
    expect(run(100, 0, 0)).toEqual([]);
  });

  it('says nothing while nothing changes', () => {
    const { run } = setup();
    expect(run(100, 0, 0)).toEqual([]);
  });
});
