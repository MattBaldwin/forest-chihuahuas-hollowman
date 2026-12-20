/** Bundled by the cross-engine test and run in Chromium: fingerprints worlds for seeds. */
import { generateWorld, worldFingerprint } from '../src';
import { FIXTURE_ZONES } from './fixture-zones';

(globalThis as unknown as { fingerprints: (seeds: string[]) => string[] }).fingerprints = (seeds) =>
  seeds.map((seed) => worldFingerprint(generateWorld({ seed, zones: FIXTURE_ZONES })));
