/**
 * `pnpm perf:check` (#156): measure, compare with the budgets, fail on regressions.
 *
 * 1. Node: the sim's tick time with a full room, and what each of its clients receives per second
 *    (wire snapshots and roster, 10 players + 40 chihuahuas at 150 ms round trip; `net-bench`).
 * 2. Browser (production build, headless Chromium on SwiftShader): per-preset render counters at
 *    fixed viewpoints, first-playable bytes, and the 60 s benchmark path (archived).
 * 3. Compare with `FRAME_BUDGETS` / `GLOBAL_BUDGETS` (apps/client/src/engine/perf/budgets.ts) and
 *    the known debt in `known-debt.json`; print a table; exit 1 on anything over budget that is
 *    not recorded debt, or on debt that grew.
 *
 * Options:
 *   --skip-build       reuse apps/client/dist-perf
 *   --skip-render      Node measurements only
 *   --no-path          skip the 60 s benchmark path
 *   --levels=LOW,HIGH  presets to render (default: all)
 *   --write-baseline   write baseline.json from this run
 *   --record-debt      add every over-budget measurement to known-debt.json (use only with the
 *                      issue numbers reviewed; never to hide a regression)
 *   --out=<dir>        results folder (default tools/perf/out)
 */
import { MAX_PARTY_SIZE } from '@fch/protocol';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FRAME_BUDGETS, GLOBAL_BUDGETS } from '../../../apps/client/src/engine/perf/budgets';
import { BENCH_VIEWS } from '../../../apps/client/src/engine/perf/bench-path';
import { QUALITY_LEVELS, type QualityLevel } from '../../../apps/client/src/engine/quality';
import {
  checkBudgets,
  debtFor,
  failed,
  markdownReport,
  type DebtEntry,
  type Measurement,
} from './budget-check';
import { issueFor } from './debt-issues';
import { runRenderBench, startPreview, type RenderBenchResult } from './render-bench';
import { runNetBench, type NetBenchResult } from './net-bench';
import { runSimBench, type SimBenchResult } from './sim-bench';

const here = dirname(fileURLToPath(import.meta.url));
const toolDir = resolve(here, '..');
const repoRoot = resolve(toolDir, '../..');
const clientDir = join(repoRoot, 'apps/client');
const DEBT_FILE = join(toolDir, 'known-debt.json');
const BASELINE_FILE = join(toolDir, 'baseline.json');
const PREVIEW_PORT = 4180;

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;

const VIEW_METRICS = [
  ['drawCalls', 'draw calls', 'count'],
  ['triangles', 'triangles', 'count'],
  ['programs', 'shader programs', 'count'],
  ['textureBytes', 'GPU memory', 'bytes'],
  ['shadowLights', 'shadow-casting lights', 'count'],
] as const;

export function simMeasurements(
  sim: SimBenchResult,
  net: NetBenchResult,
  creatures?: SimBenchResult,
): Measurement[] {
  // The same room with creature spawning (#46) and wild chihuahua encounters (#64) on, at night:
  // held to the same budgets, so neither switch is ever flipped on untested.
  const withCreatures: Measurement[] = creatures
    ? [
        {
          id: 'sim.creatures.tickMeanMs',
          label: `Sim tick mean, ${creatures.players} players + ${creatures.enemies} creatures (${creatures.wave} in the night wave) + ${creatures.chihuahuas} wild chihuahuas at night (2× margin)`,
          value: creatures.tickMs.mean,
          budget: GLOBAL_BUDGETS.ciSimTickMs,
          unit: 'ms',
        },
        {
          id: 'sim.creatures.tickP95Ms',
          label: `Sim tick p95, ${creatures.players} players + ${creatures.enemies} creatures (${creatures.wave} in the night wave) + ${creatures.chihuahuas} wild chihuahuas at night`,
          value: creatures.tickMs.p95,
          budget: GLOBAL_BUDGETS.serverTickMs,
          unit: 'ms',
        },
      ]
    : [];
  return [
    {
      id: 'sim.tickMeanMs',
      label: `Sim tick mean, ${sim.players} players (2× margin)`,
      value: sim.tickMs.mean,
      budget: GLOBAL_BUDGETS.ciSimTickMs,
      unit: 'ms',
    },
    {
      id: 'sim.tickP95Ms',
      label: `Sim tick p95, ${sim.players} players`,
      value: sim.tickMs.p95,
      budget: GLOBAL_BUDGETS.serverTickMs,
      unit: 'ms',
    },
    {
      id: 'net.snapshotBytesPerSecond',
      label: `Downstream per client, ${net.players} players + ${net.chihuahuas} wandering chihuahuas at ${net.rttMs} ms (snapshots ${net.snapshotBytes.mean} B mean × 20 Hz, plus roster)`,
      value: net.bytesPerSecond,
      budget: GLOBAL_BUDGETS.networkDownBytesPerSecond,
      unit: 'bytes/s',
    },
    ...withCreatures,
  ];
}

export function renderMeasurements(render: RenderBenchResult): Measurement[] {
  const out: Measurement[] = [];
  for (const level of Object.keys(render.views) as QualityLevel[]) {
    const views = render.views[level].views ?? {};
    const budget = FRAME_BUDGETS[level];
    for (const view of BENCH_VIEWS) {
      const v = views[view];
      if (!v) continue;
      for (const [key, label, unit] of VIEW_METRICS) {
        out.push({
          id: `${level}.${view}.${key}`,
          label: `${level} ${view}: ${label}`,
          value: v[key],
          budget:
            key === 'shadowLights'
              ? budget.shadowLights + (budget.localFlashlightShadow ? 1 : 0)
              : budget[key],
          unit,
        });
      }
    }
  }
  // Uploads on the path (#412), per frame: most of them recur every frame, so totals would grow
  // with the frame rate.
  const uploads = render.path?.uploads;
  if (uploads) {
    const limit = GLOBAL_BUDGETS.pathUploads;
    const over = `over ${uploads.frames} frames of the flight`;
    out.push(
      {
        id: 'path.uploads.callsMean',
        label: `Path uploads: calls per frame, mean ${over}`,
        value: uploads.calls.mean,
        budget: limit.callsMean,
        unit: 'count',
      },
      {
        id: 'path.uploads.callsWorst',
        label: 'Path uploads: calls in the worst frame',
        value: uploads.calls.worst,
        budget: limit.callsWorst,
        unit: 'count',
      },
      {
        id: 'path.uploads.bytesMean',
        label: `Path uploads: bytes per frame, mean ${over}`,
        value: uploads.bytes.mean,
        budget: limit.bytesMean,
        unit: 'bytes',
      },
      {
        id: 'path.uploads.bytesWorst',
        label: 'Path uploads: bytes in the worst frame',
        value: uploads.bytes.worst,
        budget: limit.bytesWorst,
        unit: 'bytes',
      },
    );
  }
  // The circle round the camp: every step comes on much that is new, so its mean says little beside
  // the flight's, but a frame there may upload no more than any other.
  const atCamp = render.path?.uploadsAtCamp;
  if (atCamp) {
    const limit = GLOBAL_BUDGETS.pathUploads;
    out.push(
      {
        id: 'path.uploadsAtCamp.callsWorst',
        label: `Uploads round the camp: calls in the worst of ${atCamp.frames} frames`,
        value: atCamp.calls.worst,
        budget: limit.callsWorst,
        unit: 'count',
      },
      {
        id: 'path.uploadsAtCamp.bytesWorst',
        label: `Uploads round the camp: bytes in the worst of ${atCamp.frames} frames`,
        value: atCamp.bytes.worst,
        budget: limit.bytesWorst,
        unit: 'bytes',
      },
    );
  }
  out.push({
    id: 'load.firstPlayableBytes',
    label: 'First-playable bytes (gzipped JS + assets)',
    value: render.firstPlayable.total,
    budget: GLOBAL_BUDGETS.firstPlayableBytes,
    unit: 'bytes',
  });
  return out;
}

function readDebt(): DebtEntry[] {
  if (!existsSync(DEBT_FILE)) return [];
  return (JSON.parse(readFileSync(DEBT_FILE, 'utf8')) as { entries: DebtEntry[] }).entries;
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

/** Drop the numbers a software GPU makes meaningless (frame and GPU times). */
function cpuSideOnly(result: unknown): unknown {
  const r = { ...(result as Record<string, unknown>) };
  delete r.frameMs;
  delete r.gpuMs;
  const verdict = { ...(r.verdict as Record<string, unknown>) };
  delete verdict.frameP95;
  delete verdict.gpuP95;
  r.verdict = verdict;
  r.ciNote = 'CI renders on SwiftShader (a CPU GPU): frame and GPU times are omitted.';
  return r;
}

async function main(): Promise<void> {
  const outDir = resolve(option('out') ?? join(toolDir, 'out'));
  const levels = (option('levels')?.split(',') ?? QUALITY_LEVELS).map((l) =>
    l.toUpperCase(),
  ) as QualityLevel[];

  console.log('sim: 10-player room, 60 s of ticks…');
  const sim = await runSimBench();
  console.log(`sim: tick mean ${sim.tickMs.mean} ms, p95 ${sim.tickMs.p95} ms`);
  console.log(
    'sim: the same room at night with creatures (#46), wild chihuahuas (#64) and a full night wave (#51) on…',
  );
  const simCreatures = await runSimBench({ creatures: true, chihuahuas: true, waves: true });
  // A room with no creatures in it would pass while measuring nothing.
  if (simCreatures.enemies === 0) throw new Error('perf: no creatures spawned with spawning on');
  if (simCreatures.chihuahuas === 0) {
    throw new Error('perf: no wild chihuahuas with encounters on');
  }
  if (simCreatures.wave === 0) throw new Error('perf: no night wave with waves on and Mark set');
  if (simCreatures.crew !== simCreatures.players * MAX_PARTY_SIZE) {
    throw new Error(`perf: ${simCreatures.crew} chihuahuas in parties, not a full crew each`);
  }
  console.log(
    `sim: ${simCreatures.enemies} creatures (${simCreatures.wave} of them the night wave, cap ${simCreatures.waveCap}), ${simCreatures.chihuahuas} wild chihuahuas, ${simCreatures.crew} in crews, tick mean ${simCreatures.tickMs.mean} ms, p95 ${simCreatures.tickMs.p95} ms`,
  );
  console.log('net: 10 clients, 60 s at 150 ms round trip…');
  const net = await runNetBench();
  // For comparison only: the benchmark stand-ins' smooth orbit (easy for prediction).
  const netOrbit = await runNetBench({ chihuahuaMotion: 'orbit' });
  console.log(
    `net: snapshot mean ${net.snapshotBytes.mean} B, max ${net.snapshotBytes.max} B; ${net.kbps} kbps per client (orbiting chihuahuas: ${netOrbit.kbps} kbps)`,
  );
  const measurements = simMeasurements(sim, net, simCreatures);

  let render: RenderBenchResult | null = null;
  if (!flag('skip-render')) {
    if (!flag('skip-build')) {
      console.log('build: client (dist-perf)…');
      const built = spawnSync(
        'pnpm',
        ['exec', 'vite', 'build', '--outDir', 'dist-perf', '--emptyOutDir', '--logLevel', 'warn'],
        { cwd: clientDir, stdio: 'inherit' },
      );
      if (built.status !== 0) throw new Error('Client build failed');
    }
    const preview = await startPreview(clientDir, 'dist-perf', PREVIEW_PORT);
    try {
      render = await runRenderBench({ url: preview.url, levels, path: !flag('no-path') });
    } finally {
      preview.stop();
    }
    measurements.push(...renderMeasurements(render));
  }

  let debt = readDebt();
  if (flag('record-debt')) {
    const known = new Set(debt.map((d) => d.id));
    const fresh = checkBudgets(measurements, [])
      .filter((r) => r.status === 'over' && !known.has(r.id))
      .map((r) => {
        const { issue, note } = issueFor(r.id);
        return debtFor(r, issue, note);
      });
    debt = [...debt, ...fresh].sort((a, b) => a.id.localeCompare(b.id));
    writeJson(DEBT_FILE, {
      $comment:
        'Measurements over budget when recorded (#156). The gate passes while each stays at or under its cap and fails if it grows. Delete an entry once its issue brings it under budget. Never raise a cap to make CI pass.',
      entries: debt,
    });
    console.log(`debt: recorded ${fresh.length} new entries in known-debt.json`);
  }

  const results = checkBudgets(measurements, debt);
  const report = markdownReport(results);
  console.log(`\n${report}\n`);
  writeJson(join(outDir, 'results.json'), { sim, simCreatures, net, netOrbit, render, results });
  writeFileSync(join(outDir, 'report.md'), `${report}\n`);
  if (render?.path) writeJson(join(outDir, 'bench-path.json'), cpuSideOnly(render.path));
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Performance budgets\n\n${report}\n`);
  }
  if (flag('write-baseline')) {
    writeJson(BASELINE_FILE, {
      $comment:
        'Baseline measured by `pnpm perf:check --write-baseline` (#156): 1920×1080, DPR 1, headless Chromium on SwiftShader; Node sim on the CI runner class.',
      measurements: Object.fromEntries(measurements.map((m) => [m.id, m.value])),
      sim,
      net,
      netOrbit,
      firstPlayable: render
        ? {
            total: render.firstPlayable.total,
            raw: render.firstPlayable.raw,
            largest: [...render.firstPlayable.files].sort((a, b) => b.bytes - a.bytes).slice(0, 10),
          }
        : null,
      pathCpu: render?.path ? cpuSideOnly(render.path) : null,
    });
  }
  const bad = failed(results);
  if (bad.length > 0) {
    console.error(`\n${bad.length} measurement(s) over budget:`);
    for (const r of bad) console.error(`- ${r.label}: ${r.value} > ${r.debt?.cap ?? r.budget}`);
    process.exitCode = 1;
  } else {
    console.log('All performance budgets met (or within recorded debt).');
  }
}

await main();
