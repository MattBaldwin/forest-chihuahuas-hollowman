import { describe, expect, it } from 'vitest';
import { enemyIdOf, receiveEnemyEvents, resetEnemyState } from '../src/state/enemy-store';

describe('enemy store (#49)', () => {
  it('learns which enemy each is, replaces all on a full sync, and forgets on reset', () => {
    receiveEnemyEvents([
      { type: 'ENEMIES', tick: 1, full: true, enemies: [{ entity: 4, enemyId: 'enemy.rattler' }] },
      {
        type: 'ENEMIES',
        tick: 2,
        full: false,
        enemies: [{ entity: 5, enemyId: 'enemy.hollowed' }],
      },
    ]);
    expect(enemyIdOf(4)).toBe('enemy.rattler');
    expect(enemyIdOf(5)).toBe('enemy.hollowed');
    receiveEnemyEvents([
      { type: 'ENEMIES', tick: 3, full: true, enemies: [{ entity: 6, enemyId: 'enemy.rattler' }] },
    ]);
    expect(enemyIdOf(4)).toBeUndefined();
    expect(enemyIdOf(6)).toBe('enemy.rattler');
    resetEnemyState();
    expect(enemyIdOf(6)).toBeUndefined();
  });
});
