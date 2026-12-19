import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index';

describe('@fch/worldgen', () => {
  it('builds and exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@fch/worldgen');
  });
});
