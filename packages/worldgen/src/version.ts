import { WORLDGEN_VERSION } from './types';

/**
 * What a client and a server must agree on before they can share a world (#149). Clients rebuild
 * the world from the seed in WELCOME instead of receiving it, so both sides need the same
 * generator (`worldgenVersion`) and the same content it reads (`worldContentHash`). If either
 * differs, the two worlds differ silently: the server rejects the join with `VERSION_MISMATCH`.
 */
export interface WorldVersion {
  worldgenVersion: number;
  /** `worldContentHash()` of everything `generateWorld` reads (zones, trees, cover, sites). */
  worldContentHash: string;
}

/**
 * JSON with object keys sorted, so the same content gives the same text whatever order its
 * fields were built in. Numbers use JavaScript's shortest round-trip form, which every engine
 * prints the same way.
 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    // `undefined` (an absent optional field) is skipped by the object case below.
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** 32-bit FNV-1a over UTF-16 code units, from a given basis. */
function fnv1a(text: string, basis: number): number {
  let h = basis;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A 64-bit fingerprint (16 hex digits) of the content worldgen reads: two 32-bit FNV-1a hashes
 * from different bases over its canonical JSON. Not cryptographic; it only has to tell two
 * builds' content apart. Any change to that content, even one worldgen ignores (a zone's name),
 * changes it: a client and a server built from the same commit always match.
 */
export function worldContentHash(content: unknown): string {
  const text = canonicalJson(content);
  const hex = (n: number) => n.toString(16).padStart(8, '0');
  return hex(fnv1a(text, 0x811c9dc5)) + hex(fnv1a(text, 0x050c5d1f));
}

const cache = new WeakMap<object, WorldVersion>();

/** This build's `WorldVersion` for the given worldgen content (cached per content object). */
export function worldVersion(content: object): WorldVersion {
  let version = cache.get(content);
  if (!version) {
    version = { worldgenVersion: WORLDGEN_VERSION, worldContentHash: worldContentHash(content) };
    cache.set(content, version);
  }
  return version;
}

/** Whether `other` (from the far side of a connection) matches `ours`. */
export function sameWorldVersion(ours: WorldVersion, other: Partial<WorldVersion>): boolean {
  return (
    other.worldgenVersion === ours.worldgenVersion &&
    other.worldContentHash === ours.worldContentHash
  );
}
