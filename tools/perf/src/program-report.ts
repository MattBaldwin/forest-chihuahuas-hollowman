/**
 * The shader programs each preset holds (#339), from the benchmark's program census: how many
 * are alive (what the budget gates), how many a frame drew after the game started, how many only
 * the loading frames drew, and how many were compiled and never drawn. Pure; unit tested.
 */
import type { BenchResult } from '../../../apps/client/src/engine/perf/bench-results';
import type { CensusEntry, ProgramUse } from '../../../apps/client/src/engine/perf/program-census';

const USE_HEADING: Record<ProgramUse, string> = {
  play: 'Drawn in play',
  load: 'Drawn only while loading (the warm-up frame)',
  never: 'Compiled, never drawn',
};

/** The counts per preset, as a Markdown table (the CI summary and report.md). */
export function programSummary(views: Readonly<Record<string, BenchResult>>): string {
  const rows = Object.entries(views).flatMap(([level, result]) => {
    const c = result.programCensus;
    return c
      ? [`| ${level} | ${c.alive} | ${c.drawnInPlay} | ${c.drawnAtLoadOnly} | ${c.neverDrawn} |`]
      : [];
  });
  if (rows.length === 0) return '';
  return [
    '### Shader programs (#339)',
    '',
    'The shader warm-up runs as it does on a GPU, so "alive" is what a phone holds; the budget gates it.',
    '',
    '| Preset | Alive | Drawn in play | Drawn only while loading | Never drawn |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...rows,
  ].join('\n');
}

function line(e: CensusEntry): string {
  const tags = [
    e.pass === 'scene' ? '' : e.pass,
    e.side ? `${e.side} pass` : '',
    e.variantOf !== undefined ? `variant of #${e.variantOf}` : '',
  ].filter(Boolean);
  const who = e.askedBy.length > 0 ? e.askedBy.join('; ') : '(unknown)';
  return `- #${e.id} ${e.name || '(unnamed)'}${tags.length ? ` [${tags.join(', ')}]` : ''}: ${who}`;
}

/** Every alive program per preset, grouped by use, with what asked for it (programs.md). */
export function programListing(views: Readonly<Record<string, BenchResult>>): string {
  const out: string[] = ['# Shader programs alive per preset (#339)', ''];
  for (const [level, result] of Object.entries(views)) {
    const c = result.programCensus;
    if (!c) continue;
    out.push(`## ${level}: ${c.alive} alive`, '');
    for (const use of ['play', 'load', 'never'] as const) {
      const list = c.entries.filter((e) => e.alive && e.use === use);
      out.push(`### ${USE_HEADING[use]}: ${list.length}`, '', ...list.map(line), '');
    }
  }
  return out.join('\n');
}
