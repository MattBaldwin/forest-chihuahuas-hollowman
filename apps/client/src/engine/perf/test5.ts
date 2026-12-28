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
  type ClocksResult,
  type SlowCase,
  clocksPlan,
  showClocksCard,
} from './clocks-test';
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

/** What follows each half: the reload after the first, the one card after the second. */
export function test5Done(
  tab: Test5Tab,
  show: typeof showClocksCard = showClocksCard,
): (result: ClocksResult, env: Record<string, string>, doc: Document) => void {
  const again = () => {
    const p = new URLSearchParams(tab.search());
    p.delete('trees');
    tab.restart(`?${p.toString()}`);
  };
  return (result, env, doc) => {
    if (!farTrees(tab.search())) {
      if (tab.keep({ result, env })) {
        tab.restart(withParam(tab.search(), 'trees', 'far'));
        return;
      }
      show(doc, result, env, {
        title: TEST5,
        note: 'trees=far not run: this tab could not keep the first half',
        again,
      });
      return;
    }
    const first = tab.take();
    if (!first) {
      show(
        doc,
        result,
        { ...env },
        { title: TEST5, note: 'trees=far half only: the first half was lost', again },
      );
      return;
    }
    show(doc, first.result, first.env, { title: TEST5, far: result, again });
  };
}

/** The test, for `?bench=test5`; a page without `&grass=opaque` starts again with it first. */
export function speedTest5(
  opts: { monitor: PerfMonitor; preset: string; doc?: Document },
  tab = browserTab,
): ClocksTest {
  if (!opaqueGrass(tab.search())) tab.restart(withParam(tab.search(), 'grass', 'opaque'));
  const far = farTrees(tab.search());
  return new ClocksTest({
    ...opts,
    plan: (io, fastMs) =>
      clocksPlan(io, {
        fastMs,
        cases: far ? TEST5_FAR_CASES : TEST5_CASES,
        hold: false,
        budget: far ? TEST5_FAR_BUDGET_S : TEST5_BUDGET_S,
        name: far ? `${TEST5}, trees=far` : TEST5,
      }),
    done: test5Done(tab),
  });
}
