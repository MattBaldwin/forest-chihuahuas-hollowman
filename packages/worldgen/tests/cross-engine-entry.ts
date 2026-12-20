/** Bundled by the cross-engine test and run in Chromium: fingerprints worlds for seeds. */
import { loadGameContent, worldContent } from '@fch/content';
import { generateWorld, sceneryFingerprint, worldFingerprint } from '../src';
import { FIXTURE_ZONES } from './fixture-zones';

(globalThis as unknown as { fingerprints: (seeds: string[]) => string[] }).fingerprints = (seeds) =>
  seeds.map((seed) => worldFingerprint(generateWorld({ seed, zones: FIXTURE_ZONES })));

/** Terrain and scenery from the shipped content (trees and their colliders, sites, trails). */
(globalThis as unknown as { scenery: (seeds: string[]) => string[] }).scenery = (seeds) => {
  const content = worldContent(loadGameContent());
  return seeds.map((seed) => {
    const w = generateWorld({ seed, ...content });
    return `${worldFingerprint(w)}/${sceneryFingerprint(w)}`;
  });
};
