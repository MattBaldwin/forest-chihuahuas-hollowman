import { MarkRulesType, MarkSourceType, PoiType, loadGameContent } from '@fch/content';
import type { Phase, SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/events';
import { createMark, type MarkEnemy, type MarkPlayer } from '../src/mark/mark';

/**
 * Mark (#51) over scripted enemies and players: it reads what the AI decided each tick (who went
 * for whom, who gave up) and the phase changes, and keeps each player's Mark.
 */

const CONTENT = loadGameContent();
const RULES = CONTENT.all(MarkRulesType)[0]!;
const amount = (kind: string) => CONTENT.all(MarkSourceType).find((s) => s.kind === kind)!.amount!;
const FLED = amount('FLED');
const LEFT = amount('LEFT_ALIVE');
const CAIRN = CONTENT.require(PoiType, 'poi.bone-cairn').mark!;

const ANN = 1;
const BO = 2;

function bench() {
  const events = new EventBus();
  let enemies: MarkEnemy[] = [];
  const players: MarkPlayer[] = [
    { eid: ANN, x: 0, z: 0, up: true },
    { eid: BO, x: 100, z: 0, up: true },
  ];
  let tick = 0;
  let phase: Phase = 'DAY';
  const mark = createMark({
    events,
    content: CONTENT,
    tick: () => tick,
    audience: (eid) => (eid === ANN ? 'ann' : 'bo'),
    enemies: () => enemies,
    players: () => players,
    zoneAt: (x) => (x < 50 ? 'zone.whispering-pines' : 'zone.bone-orchard'),
    pois: [{ id: 7, poi: 'poi.bone-cairn', x: 200, z: 0, radius: 6 }],
    waveSize: (total, n) => Math.round(total / n),
    waveOff: () => null,
  });
  const to = (next: Phase) => {
    events.emit({ type: 'PHASE_CHANGED', tick, from: phase, to: next, day: 1 } as SimEvent);
    phase = next;
  };
  return {
    events,
    mark,
    players,
    /** Enemies as the AI left them this tick, then one Mark update. */
    step(...e: Partial<MarkEnemy>[]) {
      enemies = e.map((x, i) => ({
        eid: 100 + i,
        enemyId: 'enemy.hollowed',
        state: 'PATROL',
        target: null,
        x: 0,
        z: 0,
        defeated: false,
        ...x,
      }));
      tick++;
      mark.update();
    },
    to,
    changes: () =>
      events
        .drain()
        .filter((e): e is Extract<SimEvent, { type: 'MARK_CHANGED' }> => e.type === 'MARK_CHANGED'),
  };
}

describe('Mark accrual (#51)', () => {
  it('a chase that gives up marks who it chased, once', () => {
    const b = bench();
    b.step({ eid: 100, state: 'PATROL' });
    b.step({ eid: 100, state: 'CHASE', target: ANN });
    b.step({ eid: 100, state: 'ATTACK', target: ANN });
    b.step({ eid: 100, state: 'SEARCH', target: null });
    expect(b.mark.of(ANN)).toBe(0);
    b.step({ eid: 100, state: 'PATROL' });
    expect(b.mark.of(ANN)).toBe(FLED);
    expect(b.mark.of(BO)).toBe(0);
    // It goes for them again, and gives up again: the same enemy counts once a day.
    b.step({ eid: 100, state: 'CHASE', target: ANN });
    b.step({ eid: 100, state: 'IDLE' });
    expect(b.mark.of(ANN)).toBe(FLED);
    const [change] = b.changes();
    expect(change).toMatchObject({
      entityId: ANN,
      mark: FLED,
      delta: FLED,
      reason: 'FLED',
      enemyId: 'enemy.hollowed',
    });
    expect(b.mark.angered([ANN])).toEqual(new Map([['enemy.hollowed', FLED]]));
    expect(b.mark.zones([ANN])).toEqual(new Map([['zone.whispering-pines', FLED]]));
  });

  it('one that only saw them adds nothing: sneaking past stays clean', () => {
    const b = bench();
    // It hears or glimpses Ann and looks for her, but never goes for her.
    for (const state of ['PATROL', 'INVESTIGATE', 'SEARCH', 'PATROL', 'IDLE']) {
      b.step({
        eid: 100,
        state,
        target: state === 'INVESTIGATE' || state === 'SEARCH' ? ANN : null,
      });
    }
    b.to('DUSK');
    expect(b.mark.of(ANN)).toBe(0);
  });

  it('kills add nothing; one left alive at dusk adds the larger source, not both', () => {
    const b = bench();
    // 100 chases Ann and is killed; 101 chases Ann, gives up (FLED), and lives; 102 chases Bo and
    // is still after him at dusk.
    b.step(
      { eid: 100, state: 'CHASE', target: ANN },
      { eid: 101, state: 'CHASE', target: ANN, enemyId: 'enemy.rattler' },
      { eid: 102, state: 'CHASE', target: BO, x: 100 },
    );
    b.step(
      { eid: 100, state: 'ATTACK', target: ANN, defeated: true },
      { eid: 101, state: 'PATROL', enemyId: 'enemy.rattler' },
      { eid: 102, state: 'CHASE', target: BO, x: 100 },
    );
    expect(b.mark.of(ANN)).toBe(FLED);
    b.to('DUSK');
    // 101: FLED then LEFT_ALIVE, which is larger: Ann gets the difference, so LEFT_ALIVE in all.
    expect(b.mark.of(ANN)).toBe(Math.max(FLED, LEFT));
    expect(b.mark.of(BO)).toBe(LEFT);
    expect(b.mark.angered([ANN, BO])).toEqual(
      new Map([
        ['enemy.rattler', Math.max(FLED, LEFT)],
        ['enemy.hollowed', LEFT],
      ]),
    );
    const summary = b.events.drain().find((e) => e.type === 'DUSK_SUMMARY');
    expect(summary).toMatchObject({
      players: [
        { entityId: ANN, mark: Math.max(FLED, LEFT) },
        { entityId: BO, mark: LEFT },
      ],
      total: Math.max(FLED, LEFT) + LEFT,
      kinds: expect.arrayContaining(['enemy.rattler', 'enemy.hollowed']),
    });
  });

  it('a player downed by it did not flee it', () => {
    const b = bench();
    b.step({ eid: 100, state: 'CHASE', target: ANN });
    b.players[0] = { ...b.players[0]!, up: false };
    b.step({ eid: 100, state: 'PATROL' });
    expect(b.mark.of(ANN)).toBe(0);
  });

  it('only the Hollowman’s own count: kinds in no zone table do not', () => {
    const b = bench();
    b.step({ eid: 100, state: 'CHASE', target: ANN, enemyId: 'enemy.wild-chihuahua' });
    b.step({ eid: 100, state: 'PATROL', enemyId: 'enemy.wild-chihuahua' });
    b.to('DUSK');
    expect(b.mark.of(ANN)).toBe(0);
  });

  it('a hostile place marks whoever enters it, once a day; others mark no one', () => {
    const b = bench();
    expect(CONTENT.all(PoiType).filter((p) => p.mark).length).toBeLessThanOrEqual(2);
    b.players[1] = { ...b.players[1]!, x: 198 };
    b.step();
    b.step();
    expect(b.mark.of(BO)).toBe(CAIRN);
    expect(b.changes()).toMatchObject([{ reason: 'POI', poiId: 'poi.bone-cairn' }]);
    b.to('DUSK');
    b.to('NIGHT');
    b.to('DAWN');
    b.to('DAY');
    const kept = Math.floor(CAIRN * RULES.keepAfterDawn);
    expect(b.mark.of(BO)).toBe(kept);
    b.step();
    expect(b.mark.of(BO)).toBe(kept + CAIRN);
  });
});

describe('Mark over days (#51)', () => {
  it(`keeps ${RULES.keepAfterDawn * 100}% after a night survived`, () => {
    const b = bench();
    b.mark.set(ANN, 20);
    b.changes();
    b.to('DUSK');
    b.to('NIGHT');
    b.to('DAWN');
    expect(b.mark.of(ANN)).toBe(Math.floor(20 * RULES.keepAfterDawn));
    expect(b.changes()).toMatchObject([
      { entityId: ANN, reason: 'DAWN', delta: Math.floor(20 * RULES.keepAfterDawn) - 20 },
    ]);
  });

  it('keeps all of it after a team wipe', () => {
    const b = bench();
    b.mark.set(ANN, 20);
    b.to('DUSK');
    b.to('NIGHT');
    b.events.emit({ type: 'TEAM_WIPED', tick: 1, downed: [ANN, BO] });
    b.to('DAWN');
    expect(b.mark.of(ANN)).toBe(20);
    // The next night survived fades it again.
    b.to('DAY');
    b.to('DUSK');
    b.to('NIGHT');
    b.to('DAWN');
    expect(b.mark.of(ANN)).toBe(Math.floor(20 * RULES.keepAfterDawn));
  });

  it('a new day forgets who went for whom: the same enemy counts again', () => {
    const b = bench();
    b.step({ eid: 100, state: 'CHASE', target: ANN });
    b.step({ eid: 100, state: 'PATROL' });
    b.to('DUSK');
    b.to('NIGHT');
    b.to('DAWN');
    const after = b.mark.of(ANN);
    b.step({ eid: 100, state: 'CHASE', target: ANN });
    b.step({ eid: 100, state: 'PATROL' });
    expect(b.mark.of(ANN)).toBe(after + FLED);
  });

  it('the multiplier follows the player’s own Mark, capped', () => {
    const b = bench();
    const { perMark, maxMultiplier } = RULES.multiplier;
    expect(b.mark.multiplier(ANN)).toBe(1);
    b.mark.set(ANN, 10);
    expect(b.mark.multiplier(ANN)).toBeCloseTo(1 + perMark * 10);
    expect(b.mark.multiplier(BO)).toBe(1);
    b.mark.set(ANN, 10_000);
    expect(b.mark.multiplier(ANN)).toBe(maxMultiplier);
  });
});
