import { LOAD_TASK_BUDGET_MS } from './load-tasks';
import { FRAME_BUDGETS } from './budgets';
import { resultsText, type BenchResult } from './bench-results';

const STATE_COLOR = { ok: '#9fd39a', warn: '#ffd27a', over: '#ff7b6b' } as const;
const STATE_TEXT = { ok: 'within budget', warn: 'near budget', over: 'over budget' } as const;
const MB = 1024 * 1024;

/** Copy text to the clipboard, falling back to a selected textarea (older mobile browsers). */
async function copyText(doc: Document, text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = doc.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    doc.body.append(area);
    area.select();
    let ok: boolean;
    try {
      ok = doc.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

function button(doc: Document, label: string, testId: string, onClick: () => void) {
  const b = doc.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.dataset.testid = testId;
  b.style.cssText =
    'flex:1 1 140px;min-height:48px;padding:10px 14px;font:600 16px/1.2 system-ui,sans-serif;color:#f1e9dc;background:#3a2a1c;border:1px solid #8a6a44;border-radius:8px;touch-action:manipulation';
  b.addEventListener('click', onClick);
  return b;
}

/**
 * The benchmark's results card (#156): readable on a phone (full width, 16 px text, 48 px
 * buttons), with the headline numbers against the preset's budget, "Copy results" (plain text
 * to paste into a chat or an issue), "Download JSON" and "Run again".
 */
export function showResultsCard(
  doc: Document,
  result: BenchResult,
  opts: { menuUrl: string },
): HTMLElement {
  const b = FRAME_BUDGETS[result.preset];
  const card = doc.createElement('section');
  card.dataset.testid = 'bench-results';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Benchmark results');
  card.style.cssText =
    'position:fixed;inset:0;z-index:2000;overflow:auto;padding:16px;box-sizing:border-box;background:rgba(8,10,9,.98);color:#e8e2d6;font:16px/1.45 system-ui,sans-serif;-webkit-text-size-adjust:100%';
  const inner = doc.createElement('div');
  inner.style.cssText = 'max-width:640px;margin:0 auto';
  card.append(inner);

  const h = doc.createElement('h1');
  h.textContent = `Benchmark results · ${result.preset}`;
  h.style.cssText = 'font-size:22px;margin:0 0 4px';
  const sub = doc.createElement('p');
  sub.textContent = `${result.env.gpu} · ${result.frames} frames in ${result.durationS} s`;
  sub.style.cssText = 'margin:0 0 12px;opacity:.75;word-break:break-word';
  inner.append(h, sub);

  const rows: [string, string, keyof typeof result.verdict | null][] = [
    [
      'Frame time p50 / p95 / p99',
      `${result.frameMs.p50} / ${result.frameMs.p95} / ${result.frameMs.p99} ms (budget ${b.frameMs.toFixed(1)})`,
      'frameP95',
    ],
    ['Worst hitch', `${result.frameMs.worst} ms`, null],
    [
      'GPU time p50 / p95',
      result.gpuMs ? `${result.gpuMs.p50} / ${result.gpuMs.p95} ms` : 'n/a on this device',
      result.gpuMs ? 'gpuP95' : null,
    ],
    [
      'CPU sim / scene / render / ui',
      `${result.cpuMs.sim} / ${result.cpuMs.scene} / ${result.cpuMs.render} / ${result.cpuMs.ui} ms`,
      null,
    ],
    ['Draw calls (max)', `${result.drawCalls.max} (budget ${b.drawCalls})`, 'drawCalls'],
    [
      'Triangles (max)',
      `${result.triangles.max.toLocaleString('en-US')} (budget ${b.triangles.toLocaleString('en-US')})`,
      'triangles',
    ],
    ['Shader programs', `${result.programs} (budget ${b.programs})`, 'programs'],
    ['GPU memory', `${result.textureMB} MB (budget ${b.textureBytes / MB} MB)`, 'textureMemory'],
    ['JS heap', result.heapMB === null ? 'n/a on this browser' : `${result.heapMB} MB`, null],
    [
      'Load: longest task, Play → first frame',
      !result.load
        ? 'n/a'
        : result.load.longestTaskMs === null
          ? `n/a on this browser (first frame at ${result.load.phases['first-frame'] ?? '?'} ms)`
          : `${result.load.longestTaskMs} ms (budget ${LOAD_TASK_BUDGET_MS}; first frame at ${result.load.phases['first-frame'] ?? '?'} ms)`,
      null,
    ],
  ];
  const table = doc.createElement('dl');
  table.style.cssText = 'margin:0 0 16px;display:grid;grid-template-columns:1fr;gap:8px';
  for (const [label, value, key] of rows) {
    const row = doc.createElement('div');
    row.style.cssText =
      'padding:8px 10px;border-radius:6px;background:rgba(255,255,255,.05);border-left:4px solid ' +
      (key && result.verdict[key] ? STATE_COLOR[result.verdict[key]] : '#555');
    const dt = doc.createElement('dt');
    dt.textContent = label;
    dt.style.cssText = 'font-size:14px;opacity:.75';
    const dd = doc.createElement('dd');
    dd.style.cssText = 'margin:0;font-weight:600;word-break:break-word';
    dd.textContent =
      key && result.verdict[key] ? `${value} · ${STATE_TEXT[result.verdict[key]]}` : value;
    row.append(dt, dd);
    table.append(row);
  }
  inner.append(table);

  const status = doc.createElement('p');
  status.setAttribute('aria-live', 'polite');
  status.style.cssText = 'min-height:1.4em;margin:0 0 8px';
  const actions = doc.createElement('div');
  actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;margin-bottom:16px';
  const text = resultsText(result);
  const json = JSON.stringify(result, null, 2);
  actions.append(
    button(doc, 'Copy results', 'bench-copy', () => {
      void copyText(doc, `${text}\n\n${json}`).then((ok) => {
        status.textContent = ok
          ? 'Copied. Paste it into the chat.'
          : 'Copy failed: select the text below.';
      });
    }),
    button(doc, 'Download JSON', 'bench-download', () => {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = doc.createElement('a');
      a.href = url;
      a.download = `fch-bench-${result.preset.toLowerCase()}.json`;
      doc.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }),
    button(doc, 'Run again', 'bench-again', () => location.reload()),
    button(doc, 'Main menu', 'bench-menu', () => location.assign(opts.menuUrl)),
  );
  inner.append(actions, status);

  const pre = doc.createElement('pre');
  pre.dataset.testid = 'bench-text';
  pre.textContent = text;
  pre.style.cssText =
    'white-space:pre-wrap;word-break:break-word;font:13px/1.4 ui-monospace,monospace;padding:10px;background:rgba(0,0,0,.4);border-radius:6px;user-select:text;-webkit-user-select:text';
  inner.append(pre);
  doc.body.append(card);
  return card;
}
