/**
 * Speed test 5 (#412): `?bench=test5`, from the menu. The forest's cures for the phone's slow
 * state, each against "as is", all measured in the slow state (test 4's order: from the start
 * until the clocks drop, then the rows at once, "as is" before each and after the last).
 *
 * The page runs with `&grass=opaque` (#419), so every row has the same base: "as is" is the grass
 * as it is now, opaque. The rows are data (`TEST5_CASES`): moved, cut or added here alone.
 *
 * `&trees=far` needs a page load, so the test runs in two halves: the first half's result is kept
 * in the tab (`sessionStorage`), the page starts again with `&trees=far` on its own, the second
 * half runs its rows, and one card shows both. If the tab cannot keep it, the card shows the first
 * half and says the second was not run.
 */
import { pageSearch, startWith } from '../../page-search';
import { farTrees, opaqueGrass } from '../../scenes/look-trial/flag';
import {
  ClocksTest,
  FAR,
  type ClocksResult,
  type SlowCase,
  clocksPlan,
  showClocksCard,
} from './clocks-test';
import { warmQueueWanted } from '../pipeline-warm';
import { firstSecondsText, inputOpenAt, recordFirstSeconds } from './first-seconds';
import type { PerfMonitor } from './perf-monitor';

export const TEST5 = 'Speed test 5';

/** The first half's rows, against the page as it is (`&grass=opaque`). */
export const TEST5_CASES: readonly SlowCase[] = [
  { label: 'order=near', parts: ['drawOrder'] },
  { label: 'grass: before', parts: ['grassOpaque'] },
  // With the two above, all four: neither, near first, opaque, both.
  { label: 'order=near, grass before', parts: ['drawOrder', 'grassOpaque'] },
  { label: 'one shadow sample from 15 m', parts: ['coverFarShade'] },
  { label: 'unshaded cover', parts: ['coverShaded'] },
];
/** The second half's, after the reload with `&trees=far`. */
export const TEST5_FAR_CASES: readonly SlowCase[] = [{ label: 'order=near', parts: ['drawOrder'] }];

/** Seconds each half may take from its first game frame (test 4: 170 with its hold). */
export const TEST5_BUDGET_S = 140;
export const TEST5_FAR_BUDGET_S = 90;

/** Where the first half waits in the tab for the second. */
export const TEST5_KEY = 'fch.test5.first';

/** The test's options, for `startWith` (the menu's button), as the other speed tests'. */
export const test5Search = (scale = 0.8): string => `?bench=test5&dynres=${scale}&grass=opaque`;

/** The card's name for the first seconds after the loading screen (#353). */
export const FIRST_5_S = 'first 5 s';

const withParam = (search: string, key: string, value: string): string => {
  const p = new URLSearchParams(search);
  p.set(key, value);
  return `?${p.toString()}`;
};

interface Kept {
  result: ClocksResult;
  env: Record<string, string>;
}

/** The tab's storage and the way to start it again, apart so the unit tests can stand in. */
export interface Test5Tab {
  search(): string;
  keep(kept: Kept): boolean;
  take(): Kept | null;
  restart(search: string): void;
}

export const browserTab: Test5Tab = {
  search: pageSearch,
  keep: (kept) => {
    try {
      globalThis.sessionStorage.setItem(TEST5_KEY, JSON.stringify(kept));
      return true;
    } catch {
      return false;
    }
  },
  take: () => {
    try {
      const raw = globalThis.sessionStorage.getItem(TEST5_KEY);
      globalThis.sessionStorage.removeItem(TEST5_KEY);
      return raw ? (JSON.parse(raw) as Kept) : null;
    } catch {
      return null;
    }
  },
  restart: (search) => startWith(search),
};

/** What the phone says between the halves, so that the restart is not taken for a crash. */
export const PART_2 = 'Speed test 5: part 2 of 2 next. Keep the phone open';
export const PART_2_RUNNING = 'Speed test 5, part 2 of 2 (trees=far)';
/** How long the notice is read before the page starts again (ms). */
export const PART_2_NOTICE_MS = 2500;

/** A notice over everything until the test's own banner comes (the loading screen included). */
export function part2Notice(doc: Document): HTMLElement {
  const p = doc.createElement('p');
  p.dataset.testid = 'test5-part2';
  p.setAttribute('role', 'status');
  p.textContent = PART_2;
  p.style.cssText =
    'position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 24px);transform:translateX(-50%);z-index:2001;margin:0;padding:10px 14px;background:rgba(8,10,9,.9);color:#f1e9dc;font:600 16px system-ui,sans-serif;border-radius:8px;pointer-events:none;text-align:center;max-width:90vw';
  doc.body.append(p);
  return p;
}

/** What follows each half: the reload after the first, the one card after the second. */
export function test5Done(
  tab: Test5Tab,
  show: typeof showClocksCard = showClocksCard,
  firstSeconds: () => string | null = () => null,
): (result: ClocksResult, env: Record<string, string>, doc: Document) => void {
  const again = () => {
    const p = new URLSearchParams(tab.search());
    p.delete('trees');
    tab.restart(`?${p.toString()}`);
  };
  // The same test with the warm-up queue switched the other way (#353): on the card, as the menu
  // has no room for another row on a phone held sideways.
  const queueOn = warmQueueWanted(tab.search());
  const againOther = {
    label: queueOn ? 'Run again, queue off' : 'Run again, queue on',
    run: () => {
      const p = new URLSearchParams(tab.search());
      p.delete('trees');
      if (queueOn) p.set('warmqueue', 'off');
      else p.delete('warmqueue');
      tab.restart(`?${p.toString()}`);
    },
  };
  return (result, env, doc) => {
    // This half's first seconds after the loading screen (#353): one line on the card.
    const seconds = firstSeconds();
    if (!farTrees(tab.search())) {
      if (seconds) env = { ...env, [FIRST_5_S]: seconds };
      if (tab.keep({ result, env })) {
        part2Notice(doc);
        setTimeout(() => tab.restart(withParam(tab.search(), 'trees', 'far')), PART_2_NOTICE_MS);
        return;
      }
      show(doc, result, env, {
        title: TEST5,
        note: 'trees=far not run: this tab could not keep the first half',
        again,
        againOther,
      });
      return;
    }
    const first = tab.take();
    if (!first) {
      show(doc, result, seconds ? { ...env, [FIRST_5_S]: seconds } : { ...env }, {
        title: TEST5,
        note: 'trees=far half only: the first half was lost',
        again,
        againOther,
      });
      return;
    }
    // Part 2's own opening (first frame and can-move with trees=far), beside part 1's.
    const note =
      [
        ...(env.opening ? [`opening, ${FAR}: ${env.opening}`] : []),
        ...(seconds ? [`${FIRST_5_S}, ${FAR}: ${seconds}`] : []),
      ].join('; ') || undefined;
    show(doc, first.result, first.env, { title: TEST5, far: result, again, againOther, note });
  };
}

/** The test, for `?bench=test5`; a page without `&grass=opaque` starts again with it first. */
export function speedTest5(
  opts: { monitor: PerfMonitor; preset: string; doc?: Document },
  tab = browserTab,
): ClocksTest {
  if (!opaqueGrass(tab.search())) tab.restart(withParam(tab.search(), 'grass', 'opaque'));
  const far = farTrees(tab.search());
  // Part 2: said from the first moment of the page, through the loading, until the banner.
  const notice = far ? part2Notice(opts.doc ?? document) : null;
  if (notice) notice.textContent = `${PART_2_RUNNING}: loading. Keep the phone open`;
  // Every frame from now until 5 s after the loading screen lets taps through (#353).
  const frames = recordFirstSeconds();
  const firstSeconds = () =>
    firstSecondsText(frames.frames, inputOpenAt(), warmQueueWanted(tab.search()));
  return new ClocksTest({
    ...opts,
    plan: (io, fastMs) =>
      clocksPlan(io, {
        fastMs,
        cases: far ? TEST5_FAR_CASES : TEST5_CASES,
        hold: false,
        budget: far ? TEST5_FAR_BUDGET_S : TEST5_BUDGET_S,
        name: far ? PART_2_RUNNING : TEST5,
      }),
    started: () => notice?.remove(),
    done: test5Done(tab, showClocksCard, firstSeconds),
  });
}
