import type { Page, TestInfo } from '@playwright/test';

/**
 * Failure diagnostics for the browser specs (#175, ADR 0028). Each watched page records its
 * console, page errors, failed requests and WebSocket frames from the moment it opens. When a test
 * fails, `dumpDiagnostics` prints, per page, what it was doing: the app and game state, the
 * game's load marks (`fch:game:*`), the recent log and network traffic, and the visible text; and
 * attaches a screenshot. It goes to stdout, so it lands in the CI job log as well as the report.
 */

interface Entry {
  /** ms since the watch started (shared clock for every page). */
  t: number;
  text: string;
}

interface Watched {
  name: string;
  page: Page;
  log: Entry[];
  /**
   * The page's own record (`[diag]` lines: load marks, transitions, long tasks), kept apart from
   * the console so a noisy page cannot push it out.
   */
  diag: Entry[];
  frames: Entry[];
  /** Every frame that is not a SNAPSHOT or INPUT (joins, WELCOME, LOBBY, intents). */
  control: Entry[];
  frameCounts: Map<string, number>;
}

const LOG_LIMIT = 120;
const FRAME_LIMIT = 24;
const DIAG_LIMIT = 300;

let origin = Date.now();
const watched: Watched[] = [];
const timeline: Entry[] = [];

const now = () => Date.now() - origin;

function push(list: Entry[], text: string, limit: number): void {
  list.push({ t: now(), text });
  if (list.length > limit) list.splice(0, list.length - limit);
}

/** Colyseus frame summary: protocol code and the printable text near the start (message type). */
function describeFrame(payload: string | Buffer): string {
  if (typeof payload === 'string') return `text ${payload.length}B ${payload.slice(0, 40)}`;
  const code = payload[0];
  const head = payload
    .subarray(1, 40)
    .toString('latin1')
    .replace(/[^\x20-\x7e]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length >= 3)
    .slice(0, 2)
    .join(' ');
  return `#${code} ${payload.length}B ${head}`;
}

/** The message type a frame carries, for per-type counts. */
function frameKind(direction: string, summary: string): string {
  const [, , word] = summary.split(' ');
  return `${direction} ${summary.split(' ')[0]}${word ? ` ${word}` : ''}`;
}

/** Start a fresh record (call before each test). */
export function resetDiagnostics(): void {
  origin = Date.now();
  watched.splice(0);
  timeline.splice(0);
}

/** A step of the test, on the shared timeline. */
export function note(text: string): void {
  push(timeline, text, 200);
}

/** Record everything this page does from now on. */
export async function watchPage(page: Page, name: string): Promise<void> {
  const w: Watched = {
    name,
    page,
    log: [],
    diag: [],
    frames: [],
    control: [],
    frameCounts: new Map(),
  };
  watched.push(w);
  await page.addInitScript(recordInPage);
  page.on('console', (m) => {
    const text = m.text();
    if (text.startsWith('[diag] ')) push(w.diag, text.slice('[diag] '.length), DIAG_LIMIT);
    else push(w.log, `console.${m.type()}: ${text}`, LOG_LIMIT);
  });
  page.on('pageerror', (e) => push(w.log, `PAGE ERROR: ${e.stack ?? e.message}`, LOG_LIMIT));
  page.on('crash', () => push(w.log, 'PAGE CRASHED', LOG_LIMIT));
  page.on('requestfailed', (r) =>
    push(w.log, `request failed: ${r.method()} ${r.url()} ${r.failure()?.errorText}`, LOG_LIMIT),
  );
  page.on('response', (r) => {
    if (r.status() >= 400)
      push(w.log, `HTTP ${r.status()} ${r.request().method()} ${r.url()}`, LOG_LIMIT);
  });
  page.on('websocket', (ws) => {
    push(w.log, `ws open ${ws.url()}`, LOG_LIMIT);
    const record = (direction: string) => (data: { payload: string | Buffer }) => {
      const summary = describeFrame(data.payload);
      const kind = frameKind(direction, summary);
      w.frameCounts.set(kind, (w.frameCounts.get(kind) ?? 0) + 1);
      // Snapshots stream at 20 Hz: keep the tail, but count them all.
      push(w.frames, `${direction} ${summary}`, FRAME_LIMIT);
      if (!/SNAPSHOT|INPUT/.test(summary)) push(w.control, `${direction} ${summary}`, LOG_LIMIT);
      if (/WELCOME/.test(summary) && typeof data.payload !== 'string')
        push(
          w.log,
          `WELCOME ${data.payload.toString('latin1').replace(/[^\x20-\x7e]+/g, ' ')}`,
          LOG_LIMIT,
        );
    };
    ws.on('framereceived', record('<-'));
    ws.on('framesent', record('->'));
    ws.on('socketerror', (e) => push(w.log, `ws error ${e}`, LOG_LIMIT));
    ws.on('close', () => push(w.log, `ws closed ${ws.url()}`, LOG_LIMIT));
  });
}

/**
 * Runs in the page before its scripts: records app scene changes, game-store lobby/connection
 * changes and long main-thread tasks, with `performance.now()` times, in `__FCH_DIAG__`.
 */
function recordInPage(): void {
  const events: string[] = [];
  const longTasks: string[] = [];
  Object.assign(window, { __FCH_DIAG__: { events, longTasks } });
  const at = () => Math.round(performance.now());
  // Echoed to the console as it happens: the console still reaches the test if the page's main
  // thread later blocks and `page.evaluate` can no longer answer.
  const record = (text: string) => {
    events.push(text);
    console.debug(`[diag] ${text}`);
  };
  const mark = performance.mark.bind(performance);
  performance.mark = (name: string, options?: PerformanceMarkOptions) => {
    if (name.startsWith('fch:game:')) record(`${at()} mark ${name.slice('fch:game:'.length)}`);
    return mark(name, options);
  };
  for (const type of ['webglcontextlost', 'webglcontextrestored'])
    window.addEventListener(type, () => record(`${at()} ${type}`), true);
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        longTasks.push(`${Math.round(e.startTime)}+${Math.round(e.duration)}`);
        if (e.duration >= 300)
          record(`${Math.round(e.startTime)} long task ${Math.round(e.duration)}ms`);
        if (longTasks.length > 60) longTasks.shift();
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // no long task timing in this browser
  }
  const timer = setInterval(() => {
    type Store = {
      getState(): Record<string, unknown>;
      subscribe(l: (s: Record<string, unknown>, p: Record<string, unknown>) => void): void;
    };
    const handles = (window as unknown as { __FCH__?: { app: Store; game: Store } }).__FCH__;
    if (!handles) return;
    clearInterval(timer);
    record(`${at()} handles`);
    handles.app.subscribe((s, p) => {
      if (s.scene !== p.scene || s.loading !== p.loading || s.notice !== p.notice)
        record(
          `${at()} app scene=${String(s.scene)} loading=${String(s.loading)} notice=${String(s.notice)}`,
        );
    });
    handles.game.subscribe((s, p) => {
      const phase = (x: Record<string, unknown>) => (x.lobby as { phase?: string } | null)?.phase;
      if (phase(s) !== phase(p) || s.connected !== p.connected || s.reconnecting !== p.reconnecting)
        record(
          `${at()} game lobby=${String(phase(s))} connected=${String(s.connected)} reconnecting=${String(s.reconnecting)}`,
        );
      if ((s.tick as number) > 0 && !((p.tick as number) > 0))
        record(`${at()} first snapshot tick ${String(s.tick)}`);
    });
  }, 20);
}

/** In-page state: app and game stores, load marks, session, visibility, visible text. */
function pageState(page: Page) {
  return page.evaluate(() => {
    interface Store {
      getState(): Record<string, unknown>;
    }
    const w = window as unknown as {
      __FCH__?: { app: Store; game: Store };
      __FCH_SESSION__?: { mirror: { tick: number; ids(): Iterable<number> } };
    };
    const app = w.__FCH__?.app.getState();
    const game = w.__FCH__?.game.getState();
    const lobby = game?.lobby as { phase?: string; players?: unknown[] } | null | undefined;
    const session = w.__FCH_SESSION__;
    return {
      href: location.href,
      visibility: document.visibilityState,
      hasFocus: document.hasFocus(),
      nowMs: Math.round(performance.now()),
      app: app && {
        scene: app.scene,
        loading: app.loading,
        notice: app.notice,
        sceneParams: app.sceneParams,
      },
      game: game && {
        connected: game.connected,
        reconnecting: game.reconnecting,
        gameCode: game.gameCode,
        lobbyPhase: lobby?.phase,
        lobbyPlayers: lobby?.players?.length,
        tick: game.tick,
        entities: Object.keys((game.entities as object | undefined) ?? {}).length,
      },
      session: session
        ? { tick: session.mirror.tick, ids: [...session.mirror.ids()].length }
        : null,
      marks: performance
        .getEntriesByType('mark')
        .filter((m) => m.name.startsWith('fch:game:'))
        .map((m) => `${m.name.slice('fch:game:'.length)}@${Math.round(m.startTime)}`),
      diag: (window as unknown as { __FCH_DIAG__?: unknown }).__FCH_DIAG__,
      text: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 400),
    };
  });
}

const format = (list: Entry[]) => list.map((e) => `    +${e.t}ms ${e.text}`).join('\n');

/**
 * When the test failed, print what every watched page was doing and attach screenshots. With
 * `timing`, a pass prints where its time went (the steps, each page's load and long tasks).
 */
export async function dumpDiagnostics(
  testInfo: TestInfo,
  { timing = false }: { timing?: boolean } = {},
): Promise<void> {
  if (testInfo.status === testInfo.expectedStatus) {
    if (!timing) return;
    // A pass prints only where the time went: the steps, and each page's load and transitions.
    const out = [`[e2e timing] ${testInfo.title} (${testInfo.duration}ms)`, format(timeline)];
    for (const w of watched) {
      out.push(
        `  --- ${w.name}`,
        format(w.diag),
        format(w.log.filter((e) => /^console\.error|PAGE|CRASH|Context Lost/.test(e.text))),
      );
    }
    console.log(out.join('\n'));
    return;
  }
  const out: string[] = [
    `===== e2e diagnostics: ${testInfo.title} (${testInfo.status}) at +${now()}ms =====`,
    '  timeline:',
    format(timeline),
  ];
  for (const w of watched) {
    out.push(`  --- ${w.name}`);
    if (w.page.isClosed()) {
      out.push('    (page closed)');
    } else {
      const state = await Promise.race([
        pageState(w.page).catch((e: unknown) => `evaluate failed: ${String(e)}`),
        new Promise((r) => setTimeout(() => r('evaluate timed out (main thread busy?)'), 5_000)),
      ]);
      out.push(`    state: ${JSON.stringify(state)}`);
      const shot = await w.page
        .screenshot({ timeout: 5_000 })
        .catch((e: unknown) => `screenshot failed: ${String(e)}`);
      if (typeof shot === 'string') out.push(`    ${shot}`);
      else await testInfo.attach(`${w.name}.png`, { body: shot, contentType: 'image/png' });
    }
    out.push('    frame counts: ' + JSON.stringify(Object.fromEntries(w.frameCounts)));
    out.push('    control frames:', format(w.control));
    out.push('    last frames:', format(w.frames));
    out.push('    page record:', format(w.diag));
    out.push('    log:', format(w.log));
  }
  out.push('===== end e2e diagnostics =====');
  const text = out.join('\n');
  console.log(text);
}
