/**
 * Which follow-up issue owns an over-budget measurement (#156; the performance audit's lanes).
 * Used by `--record-debt`; review every entry it writes.
 */
export function issueFor(id: string): { issue: string; note: string } {
  if (id.startsWith('net.'))
    return {
      issue: '#159',
      note: 'Full snapshots every tick; roster on change, deltas, quantization.',
    };
  if (id.startsWith('load.'))
    return {
      issue: '#161',
      note: 'Rapier wasm shipped twice (main bundle and sim worker); asset trims.',
    };
  if (id.startsWith('sim.')) return { issue: '#157', note: 'Sim tick over the CI margin.' };
  if (id.endsWith('.textureBytes'))
    return {
      issue: '#160',
      note: 'Post composer keeps two full-resolution MSAA half-float targets (input and output) plus depth.',
    };
  if (id.endsWith('.programs'))
    return {
      issue: '#339',
      note: 'The warm-up compiles every variant a player can need (#339): see-through two-pass hair, faded bodies, severed pieces.',
    };
  return {
    issue: '#160',
    note: 'Shadow casters per light, character and terrain draw cost (shadow-caster policy, terrain LOD).',
  };
}
