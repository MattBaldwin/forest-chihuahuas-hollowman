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
    phase: () => phase,
  });
  const to = (next: Phase) => {
    const from = phase;
    phase = next;
    events.emit({ type: 'PHASE_CHANGED', tick, from, to: next, day: 1 } as SimEvent);
  };
  /** Through dusk to nightfall, when Mark is counted and announced. */
  const nightfall = () => {
    to('DUSK');
    to('NIGHT');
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
    nightfall,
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
    b.nightfall();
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
    b.nightfall();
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
    b.nightfall();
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
    b.nightfall();
    b.to('DAWN');
    b.to('DAY');
    const kept = Math.floor(CAIRN * RULES.keepAfterDawn);
    expect(b.mark.of(BO)).toBe(kept);
    b.step();
    expect(b.mark.of(BO)).toBe(kept + CAIRN);
  });
});

describe('a player who leaves takes the day with them (#51 review)', () => {
  it('is not credited at nightfall, and a newcomer given their entity id starts clean', () => {
    const b = bench();
    // Bo is chased by 102, and is at the cairn.
    b.players[1] = { ...b.players[1]!, x: 198 };
    b.step({ eid: 102, state: 'CHASE', target: BO, x: 190 });
    expect(b.mark.of(BO)).toBe(CAIRN);
    // Bo leaves by day: gone from the players, and from Mark.
    const bo = b.players.splice(1, 1)[0]!;
    b.mark.remove(BO);
    b.step({ eid: 102, state: 'PATROL', x: 190 });
    b.changes();
    // Someone else joins the same day and is given Bo's entity id, at the cairn too.
    b.players.push({ ...bo });
    b.step({ eid: 102, state: 'PATROL', x: 190 });
    expect(b.mark.of(BO)).toBe(CAIRN); // the cairn marks them: it is their first visit
    expect(b.changes()).toMatchObject([{ entityId: BO, reason: 'POI' }]);
    // 102 never went for them: nothing left alive at nightfall.
    b.nightfall();
    expect(b.changes()).toEqual([]);
    expect(b.mark.of(BO)).toBe(CAIRN);
  });
});

describe('Mark is earned by day (#51 review)', () => {
  it('counts nothing at night: a chase given up at the fire, a hostile place', () => {
    const b = bench();
    b.nightfall();
    b.changes();
    b.step({ eid: 100, state: 'CHASE', target: ANN });
    b.step({ eid: 100, state: 'PATROL' });
    b.players[1] = { ...b.players[1]!, x: 198 };
    b.step();
    expect(b.mark.of(ANN)).toBe(0);
    expect(b.mark.of(BO)).toBe(0);
    expect(b.changes()).toEqual([]);
    // Nor at dawn, until the new day.
    b.to('DAWN');
    b.step({ eid: 101, state: 'CHASE', target: ANN });
    b.step({ eid: 101, state: 'PATROL' });
    expect(b.mark.of(ANN)).toBe(0);
    b.to('DAY');
    b.step({ eid: 101, state: 'CHASE', target: ANN });
    b.step({ eid: 101, state: 'PATROL' });
    expect(b.mark.of(ANN)).toBe(FLED);
  });

  it('counts through dusk, and the summary at nightfall says what is coming', () => {
    const b = bench();
    b.to('DUSK');
    b.step({ eid: 100, state: 'CHASE', target: ANN });
    b.step({ eid: 100, state: 'PATROL' });
    b.step({ eid: 101, state: 'CHASE', target: BO, x: 100 });
    expect(b.mark.of(ANN)).toBe(FLED);
    b.events.drain();
    b.to('NIGHT');
    const summary = b.events.drain().filter((e) => e.type === 'DUSK_SUMMARY');
    // One summary, at nightfall: Ann's flight and Bo's chaser, left alive, are in it.
    expect(summary).toMatchObject([{ total: Math.max(FLED, LEFT) + LEFT }]);
  });

  it('a reused entity id is a new enemy: a killed one does not stop the next counting', () => {
    const b = bench();
    // 100 goes for Ann and is killed, then its body goes.
    b.step({ eid: 100, state: 'CHASE', target: ANN });
    b.step({ eid: 100, state: 'ATTACK', target: ANN, defeated: true });
    b.step();
    // Later a new enemy gets the same id and goes for Bo; 101 goes for Ann and is despawned alive.
    b.step(
      { eid: 100, state: 'CHASE', target: BO, x: 100 },
      { eid: 101, state: 'CHASE', target: ANN },
    );
    b.step();
    b.nightfall();
    expect(b.mark.of(BO)).toBe(LEFT);
    expect(b.mark.of(ANN)).toBe(LEFT);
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
    b.nightfall();
    b.to('DAWN');
    b.to('DAY');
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
