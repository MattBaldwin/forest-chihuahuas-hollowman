import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index';

describe('@fch/content', () => {
  it('builds and exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@fch/content');
  });
});
