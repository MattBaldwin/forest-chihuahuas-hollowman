import { describe, expect, it } from 'vitest';
import { parseRoute, routePath } from '../src/router';

describe('router', () => {
  it('parses the menu and join routes', () => {
    expect(parseRoute('/')).toEqual({ name: 'MENU' });
    expect(parseRoute('')).toEqual({ name: 'MENU' });
    expect(parseRoute('/join/abc-def')).toEqual({ name: 'JOIN', code: 'ABCDEF' });
    expect(parseRoute('/join/hjk%20mnp/')).toEqual({ name: 'JOIN', code: 'HJKMNP' });
    expect(parseRoute('/join/%E0%A4%A')).toEqual({ name: 'JOIN', code: '%E0%A4%A' });
    expect(parseRoute('/join/a/b')).toEqual({ name: 'NOT_FOUND', path: '/join/a/b' });
    expect(parseRoute('/nope')).toEqual({ name: 'NOT_FOUND', path: '/nope' });
  });

  it('keeps invalid codes so the join flow can explain the problem', () => {
    expect(parseRoute('/join/abcde0')).toEqual({ name: 'JOIN', code: 'ABCDE0' });
  });

  it('builds paths', () => {
    expect(routePath({ name: 'MENU' })).toBe('/');
    expect(routePath({ name: 'JOIN', code: 'ABCDEF' })).toBe('/join/ABCDEF');
    expect(routePath({ name: 'NOT_FOUND', path: '/x' })).toBe('/x');
  });
});
