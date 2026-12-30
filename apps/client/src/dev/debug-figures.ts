import type { EntityKind, EntityState, Phase } from '@fch/protocol';
import type { NetRates } from '../engine/perf/net-meter';

/**
 * What the debug overlay shows (#30): where the local player stands and in which zone, the
 * phase and tick, how many entities of each kind the client mirrors, and the network rates.
 * Read from the client's own state; the overlay changes nothing.
 */
export interface DebugFigures {
  position: { x: number; y: number; z: number } | null;
  zone: string | null;
  phase: Phase;
  tick: number;
  entities: Partial<Record<EntityKind, number>>;
  net: NetRates;
  /** Inputs sent and not yet acknowledged by the authority. */
  pendingInputs: number | null;
}

let zoneLookup: ((x: number, z: number) => string | null) | null = null;
let pendingInputs: (() => number) | null = null;

/** The game scene: how to name the zone at a point (null when no game is shown). */
export function bindZoneLookup(lookup: ((x: number, z: number) => string | null) | null): void {
  zoneLookup = lookup;
}

/** The game scene: how many inputs are waiting for the authority (null when no game is shown). */
export function bindPendingInputs(count: (() => number) | null): void {
  pendingInputs = count;
}

export interface FigureSources {
  tick: number;
  phase: Phase;
  entities: Readonly<Record<number, EntityState>>;
  localEntityId: number | null;
  net: NetRates;
}

/** The figures, from the game state the client already holds. */
export function collectDebugFigures(s: FigureSources): DebugFigures {
  const counts: Partial<Record<EntityKind, number>> = {};
  for (const e of Object.values(s.entities)) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  const t = s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
  const position = t ? { x: t.x, y: t.y, z: t.z } : null;
  return {
    position,
    zone: position && zoneLookup ? zoneLookup(position.x, position.z) : null,
    phase: s.phase,
    tick: s.tick,
    entities: counts,
    net: s.net,
    pendingInputs: pendingInputs ? pendingInputs() : null,
  };
}

/** The overlay's lines. */
export function formatDebugFigures(f: DebugFigures): string[] {
  const p = f.position;
  const kinds = Object.entries(f.entities)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([kind, n]) => `${kind.toLowerCase()} ${n}`);
  const total = Object.values(f.entities).reduce((a, n) => a + (n ?? 0), 0);
  const kb = (bytes: number) => (bytes / 1024).toFixed(1);
  return [
    p ? `pos ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}` : 'pos –',
    `zone ${f.zone ?? '–'}`,
    `${f.phase} · tick ${f.tick}`,
    `entities ${total}${kinds.length ? ` (${kinds.join(', ')})` : ''}`,
    `net ↓ ${kb(f.net.downBytesPerSecond)} ↑ ${kb(f.net.upBytesPerSecond)} KB/s` +
      (f.pendingInputs === null ? '' : ` · ${f.pendingInputs} inputs unacked`),
  ];
}
