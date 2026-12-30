import type { EntityState } from '@fch/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import {
  bindPendingInputs,
  bindZoneLookup,
  collectDebugFigures,
  formatDebugFigures,
} from '../src/dev/debug-figures';

/** #30: the debug overlay's figures, from what the client already holds. */
const at = (x: number, y: number, z: number) =>
  ({ kind: 'PLAYER', transform: { x, y, z, yaw: 0 } }) as unknown as EntityState;
const net = { downBytesPerSecond: 2048, upBytesPerSecond: 512 };

afterEach(() => {
  bindZoneLookup(null);
  bindPendingInputs(null);
});

describe('debug figures (#30)', () => {
  it('shows position, zone, phase, tick, entities by kind and the network', () => {
    bindZoneLookup((x) => (x < 50 ? 'zone.camp' : 'zone.deep'));
    bindPendingInputs(() => 3);
    const f = collectDebugFigures({
      tick: 420,
      phase: 'DUSK',
      entities: {
        1: at(12.34, 1.5, -7),
        2: at(80, 0, 0),
        3: { kind: 'ITEM' } as EntityState,
      },
      localEntityId: 1,
      net,
    });
    expect(formatDebugFigures(f)).toEqual([
      'pos 12.3 1.5 -7.0',
      'zone zone.camp',
      'DUSK · tick 420',
      'entities 3 (item 1, player 2)',
      'net ↓ 2.0 ↑ 0.5 KB/s · 3 inputs unacked',
    ]);
  });

  it('shows dashes before the local player or the world is known', () => {
    const f = collectDebugFigures({
      tick: 0,
      phase: 'DAY',
      entities: {},
      localEntityId: null,
      net,
    });
    expect(formatDebugFigures(f)).toEqual([
      'pos –',
      'zone –',
      'DAY · tick 0',
      'entities 0',
      'net ↓ 2.0 ↑ 0.5 KB/s',
    ]);
  });
});
