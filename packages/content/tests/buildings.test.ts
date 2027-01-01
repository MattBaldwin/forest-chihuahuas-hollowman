import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import BuildingType, { checkBuildings, OUTSIDE } from '../src/types/building';
import BuildingTaskType, { checkBuildingTasks } from '../src/types/building-task';
import EnemyType, { checkEnemies } from '../src/types/enemy';

/*
 * Buildings (#485): the shipped cabin loads and keeps the rules the stalker's fairness depends on;
 * a building that breaks them (a room with nowhere to hide, no way out, a room cut off, a point
 * outside its room) is refused.
 */

const content = loadGameContent();
const cabin = content.require(BuildingType, 'building.generator-cabin');

const room = (id: string, x: number) => ({ id, x, z: 0, hx: 2, hz: 2 });

describe('buildings (#485)', () => {
  it('ships the generator cabin: every room has a hiding place, two doors out, its task and stalker', () => {
    expect(checkBuildings([cabin])).toEqual([]);
    for (const r of cabin.rooms)
      expect(
        cabin.hides.some((h) => h.room === r.id),
        r.id,
      ).toBe(true);
    expect(cabin.doorways.filter((d) => d.a === OUTSIDE)).toHaveLength(2);
    const task = content.require(BuildingTaskType, cabin.task);
    expect(task.kind).toBe('FETCH_AND_PLACE');
    expect(task.hold?.seconds).toBeGreaterThan(0);
    const stalker = content.require(EnemyType, cabin.stalker);
    expect(stalker.unkillable).toBe(true);
    expect(stalker.stalker).toBeDefined();
    expect(stalker.stalker!.arriveSeconds).toBeGreaterThanOrEqual(stalker.stalker!.warnSeconds);
    expect(cabin.chest.fixedOdds).toBe(true);
  });

  it('refuses a room with nowhere to hide, no way out, a room cut off, and a point outside its room', () => {
    const base = {
      id: 'building.bad',
      rooms: [room('a', 0), room('b', 10)],
      doorways: [{ a: OUTSIDE, b: 'a', x: 0, z: 2 }],
      hides: [{ room: 'a', x: 0, z: 0 }],
      socket: { room: 'a', x: 5, z: 0 },
      itemSpots: [],
      chest: { room: 'a', x: 0, z: 1 },
    };
    const messages = checkBuildings([base]).map((v) => v.message);
    expect(messages).toContain('room "b" has no hiding place');
    expect(messages).toContain('room "b" cannot be reached');
    expect(messages).toContain('not inside room "a"');
    const noWayOut = checkBuildings([
      { ...base, rooms: [room('a', 0)], doorways: [], socket: { room: 'a', x: 0, z: 0 } },
    ]);
    expect(noWayOut.map((v) => v.message)).toContain('no doorway leads outside');
  });

  it('gives each kind of task what it needs', () => {
    expect(checkBuildingTasks([{ id: 'x', kind: 'HOLD', place: [] }]).length).toBe(1);
    expect(checkBuildingTasks([{ id: 'x', kind: 'HOLD', place: [], hold: {} }])).toEqual([]);
    expect(checkBuildingTasks([{ id: 'x', kind: 'SET_IN_ORDER', place: ['item.a'] }]).length).toBe(
      1,
    );
    expect(checkBuildingTasks([{ id: 'x', kind: 'FETCH_AND_PLACE', place: [] }]).length).toBe(1);
  });

  it('never lets a stalker come in sooner than its warning', () => {
    const v = checkEnemies([
      {
        id: 'enemy.rude',
        walkSpeed: 1,
        runSpeed: 2,
        ai: { patrolRadius: 1, leashRadius: 2 },
        stalker: { arriveSeconds: 1, warnSeconds: 2.5 },
      },
    ]);
    expect(v.map((x) => x.path?.join('.'))).toEqual(['stalker.arriveSeconds']);
  });
});
