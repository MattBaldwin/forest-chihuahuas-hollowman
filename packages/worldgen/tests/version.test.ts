import { loadGameContent, worldContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { WORLDGEN_VERSION, sameWorldVersion, worldContentHash, worldVersion } from '../src';

describe('world version handshake values (#149)', () => {
  const content = worldContent(loadGameContent());

  it('pairs WORLDGEN_VERSION with a 64-bit hash of the content', () => {
    const version = worldVersion(content);
    expect(version.worldgenVersion).toBe(WORLDGEN_VERSION);
    expect(version.worldContentHash).toMatch(/^[0-9a-f]{16}$/);
    expect(worldVersion(content)).toBe(version); // cached per content object
  });

  it('hashes the same content the same way, whatever its key order', () => {
    // A second load of the same content: equal data, different objects.
    expect(worldContentHash(worldContent(loadGameContent()))).toBe(worldContentHash(content));
    expect(worldContentHash({ a: 1, b: [2, { c: 3, d: undefined }] })).toBe(
      worldContentHash({ b: [2, { c: 3 }], a: 1 }),
    );
  });

  it('changes when any zone changes', () => {
    const tuned = structuredClone(content);
    tuned.zones[2]!.terrain.relief += 0.5;
    expect(worldContentHash(tuned)).not.toBe(worldContentHash(content));
    const moved = structuredClone(content);
    moved.zones[0]!.outerRadius += 1;
    expect(worldContentHash(moved)).not.toBe(worldContentHash(content));
  });

  it('matches only when both the generator and the content match', () => {
    const ours = worldVersion(content);
    expect(sameWorldVersion(ours, { ...ours })).toBe(true);
    expect(sameWorldVersion(ours, { ...ours, worldgenVersion: ours.worldgenVersion - 1 })).toBe(
      false,
    );
    expect(sameWorldVersion(ours, { ...ours, worldContentHash: '0'.repeat(16) })).toBe(false);
    expect(sameWorldVersion(ours, {})).toBe(false);
  });
});
