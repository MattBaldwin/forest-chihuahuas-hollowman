/**
 * Speed test 5 (#412): the forest's cures, each against "as is", in the slow state, in two halves
 * with a reload for `&trees=far` between them, and one card.
 */
import { Group } from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  AS_IS,
  FAR,
  NO_HOLD,
  type Bin,
  type ClocksIO,
  type ClocksResult,
  clocksPlan,
  clocksText,
} from '../src/engine/perf/clocks-test';
import { benchModeFromSearch } from '../src/engine/perf/bench-url';
import type { ScenePart } from '../src/engine/perf/scene-director';
import {
  TEST5_BUDGET_S,
  TEST5_CASES,
  TEST5_FAR_BUDGET_S,
  TEST5_FAR_CASES,
  PART_2,
  PART_2_NOTICE_MS,
  PART_2_RUNNING,
  type Test5Tab,
  speedTest5,
  FIRST_5_S,
  test5Done,
  test5Search,
} from '../src/engine/perf/test5';
import { soloBots } from '../src/net/solo-bots';
import { sceneParts } from '../src/scenes/scene-parts';

const bin = (frameMs: number, scriptMs: number): Bin => ({
  frameMs,
  scriptMs,
  frames: 30,
  draws: 400,
  tris: 1e6,
});

/** A phone fast until `dropAt` s, then slow; each part off takes `cut` ms off a slow frame. */
function phone(dropAt: number, cut: Partial<Record<ScenePart, number>> = {}) {
  let t = 0;
  const off = new Set<ScenePart>();
  const said: string[] = [];
  const io: ClocksIO = {
    nextBin: async () => {
      t += 1;
      const slow = t > dropAt;
      let ms = slow ? 52 : 17;
      if (slow) for (const p of off) ms -= cut[p] ?? 0;
      return bin(ms, slow ? 10 : 3.4);
    },
    elapsed: () => t,
    hidden: () => 0,
    frames: async (n) => void (t += n / 30),
    setPart: (part, on) => (on ? off.delete(part) : off.add(part)),
    say: (text) => said.push(text),
  };
  return { io, off, said };
}

const tab = (search: string, kept: unknown = null, keeps = true) => {
  const t = {
    now: search,
    kept,
    restarts: [] as string[],
    search: () => t.now,
    keep: vi.fn((k: unknown) => {
      if (!keeps) return false;
      t.kept = k;
      return true;
    }),
    take: () => {
      const k = t.kept;
      t.kept = null;
      return k as never;
    },
    restart: (s: string) => void t.restarts.push(s),
  };
  return t as typeof t & Test5Tab;
};

/** Enough of a document for the notice: what is appended to its body. */
const fakeDoc = () => {
  const body: { textContent: string; dataset: Record<string, string>; remove(): void }[] = [];
  const doc = {
    body: { append: (el: (typeof body)[number]) => void body.push(el) },
    createElement: () => {
      const el = {
        textContent: '',
        dataset: {},
        style: {},
        setAttribute: () => undefined,
        remove: () => void body.splice(body.indexOf(el), 1),
      };
      return el;
    },
  };
  return { doc: doc as unknown as Document, body };
};

describe('speed test 5 (#412)', () => {
  it('starts from the menu with opaque grass as its base, with no bots', () => {
    const search = test5Search();
    expect(benchModeFromSearch(search)).toBe('test5');
    expect(new URLSearchParams(search).get('grass')).toBe('opaque');
    expect(new URLSearchParams(search).get('trees')).toBeNull();
    expect(soloBots(search, true)).toBe(0);
  });

  it('has the rows asked for: near first, grass before, both, far shade, unshaded cover', () => {
    expect(TEST5_CASES.map((c) => [c.label, c.parts])).toEqual([
      ['order=near', ['drawOrder']],
      ['grass: before', ['grassOpaque']],
      ['order=near, grass before', ['drawOrder', 'grassOpaque']],
      ['one shadow sample from 15 m', ['coverFarShade']],
      ['unshaded cover', ['coverShaded']],
    ]);
    expect(TEST5_FAR_CASES.map((c) => c.label)).toEqual(['order=near']);
  });

  it('measures every row in the slow state, "as is" around each, no hold, within its budget', async () => {
    const { io, off, said } = phone(20, { drawOrder: 6, grassOpaque: -1, coverShaded: 3 });
    const r = await clocksPlan(io, {
      cases: TEST5_CASES,
      hold: false,
      budget: TEST5_BUDGET_S,
      name: 'Speed test 5',
    });
    expect(r.rows.map((x) => x.label)).toEqual([
      AS_IS,
      'order=near',
      AS_IS,
      'grass: before',
      AS_IS,
      'order=near, grass before',
      AS_IS,
      'one shadow sample from 15 m',
      AS_IS,
      'unshaded cover',
      AS_IS,
    ]);
    expect(r.rows.every((x) => x.bin && !x.fast)).toBe(true);
    expect(r.rows.map((x) => x.bin!.frameMs)).toEqual([52, 46, 52, 53, 52, 47, 52, 52, 52, 49, 52]);
    expect(r.hold.skipped).toBe(NO_HOLD);
    expect(r.seconds).toBeLessThanOrEqual(TEST5_BUDGET_S);
    // Every part given back; the banner names the test, in two steps.
    expect(off.size).toBe(0);
    expect(said.some((s) => s.startsWith('Speed test 5 (2/2): order=near'))).toBe(true);
    expect(said.some((s) => s.includes('(3/'))).toBe(false);
  });

  it("puts each half's first 5 s on the card, and keeps the queue switch through the restart (#353)", async () => {
    const show = vi.fn();
    const first = tab(`${test5Search()}&warmqueue=off`);
    expect(new URLSearchParams(first.now).get('warmqueue')).toBe('off');
    const { doc } = fakeDoc();
    const one = await clocksPlan(phone(10).io, { cases: TEST5_CASES, hold: false });
    vi.useFakeTimers();
    try {
      test5Done(first, show, () => 'longest 120 ms, 1 of 300 over 100 ms, warm queue off')(
        one,
        { preset: 'MEDIUM' },
        doc,
      );
      vi.advanceTimersByTime(PART_2_NOTICE_MS);
    } finally {
      vi.useRealTimers();
    }
    expect(new URLSearchParams(first.restarts[0]).get('warmqueue')).toBe('off');
    const second = tab(first.restarts[0]!, first.kept);
    const two = await clocksPlan(phone(10).io, {
      cases: TEST5_FAR_CASES,
      hold: false,
      budget: TEST5_FAR_BUDGET_S,
    });
    test5Done(second, show, () => 'longest 90 ms, 0 of 300 over 100 ms, warm queue off')(
      two,
      { preset: 'MEDIUM', opening: 'tap › can-move 2.0' },
      doc,
    );
    const [, , env, more] = show.mock.calls[0]! as [
      unknown,
      unknown,
      Record<string, string>,
      { note: string; againOther: { label: string; run(): void } },
    ];
    expect(env[FIRST_5_S]).toBe('longest 120 ms, 1 of 300 over 100 ms, warm queue off');
    expect(more.note).toBe(
      `opening, ${FAR}: tap › can-move 2.0; ${FIRST_5_S}, ${FAR}: longest 90 ms, 0 of 300 over 100 ms, warm queue off`,
    );
    // One line each in the card's text.
    expect(clocksText(one, env, more)).toContain(`${FIRST_5_S}: longest 120 ms`);
    // The card's second "Run again" switches the queue back on, from the first half.
    expect(more.againOther.label).toBe('Run again, queue on');
    more.againOther.run();
    const on = new URLSearchParams(second.restarts.at(-1));
    expect([on.get('bench'), on.get('trees'), on.get('warmqueue')]).toEqual(['test5', null, null]);
  });

  it('offers a run with the warm-up queue off on the card of a run with it on (#353)', async () => {
    const show = vi.fn();
    const t = tab(`${test5Search()}&trees=far`, null);
    const one = await clocksPlan(phone(10).io, { cases: TEST5_CASES, hold: false });
    test5Done(t, show)(one, {}, fakeDoc().doc);
    const more = show.mock.calls[0]![3] as { againOther: { label: string; run(): void } };
    expect(more.againOther.label).toBe('Run again, queue off');
    more.againOther.run();
    const off = new URLSearchParams(t.restarts.at(-1));
    expect([off.get('bench'), off.get('grass'), off.get('trees'), off.get('warmqueue')]).toEqual([
      'test5',
      'opaque',
      null,
      'off',
    ]);
  });

  it('keeps the first half, starts again with trees=far, then shows one card of both', async () => {
    const show = vi.fn();
    const first = tab(test5Search());
    const { doc, body } = fakeDoc();
    const one = await clocksPlan(phone(10).io, { cases: TEST5_CASES, hold: false });
    vi.useFakeTimers();
    try {
      test5Done(first, show)(one, { preset: 'MEDIUM' }, doc);
      // Said first, so that the restart is not taken for a crash; then the page starts again.
      expect(body.map((el) => el.textContent)).toEqual([PART_2]);
      expect(first.restarts).toEqual([]);
      vi.advanceTimersByTime(PART_2_NOTICE_MS);
    } finally {
      vi.useRealTimers();
    }
    expect(show).not.toHaveBeenCalled();
    expect(first.restarts).toHaveLength(1);
    const next = new URLSearchParams(first.restarts[0]);
    expect([next.get('bench'), next.get('grass'), next.get('trees')]).toEqual([
      'test5',
      'opaque',
      'far',
    ]);
    // The page starts again: the second half, with what the first left in the tab.
    const second = tab(first.restarts[0]!, first.kept);
    const two = await clocksPlan(phone(10).io, {
      cases: TEST5_FAR_CASES,
      hold: false,
      budget: TEST5_FAR_BUDGET_S,
    });
    test5Done(second, show)(
      two,
      { preset: 'MEDIUM', opening: 'tap › first-frame 9.1 › can-move 2.0' },
      doc,
    );
    expect(show).toHaveBeenCalledTimes(1);
    const [, shown, env, more] = show.mock.calls[0]! as [
      Document,
      ClocksResult,
      Record<string, string>,
      { title: string; far: ClocksResult; again: () => void },
    ];
    expect(shown).toEqual(one);
    expect(env).toEqual({ preset: 'MEDIUM' });
    expect(more.far).toBe(two);
    expect(more.title).toBe('Speed test 5');
    // Both openings: part 1's in its env, part 2's (trees=far) in the note.
    expect((more as { note?: string }).note).toBe(
      `opening, ${FAR}: tap › first-frame 9.1 › can-move 2.0`,
    );
    // Taken once: running it again starts from the first half, without trees=far.
    expect(second.kept).toBeNull();
    more.again();
    const again = new URLSearchParams(second.restarts.at(-1));
    expect([again.get('bench'), again.get('grass'), again.get('trees')]).toEqual([
      'test5',
      'opaque',
      null,
    ]);
    // Both halves on the card's text, the second's rows marked.
    const text = clocksText(shown, env, more);
    expect(text).toContain(`1 start, ${FAR}:`);
    expect(text).toContain(`  ${FAR}: order=near:`);
    expect(text).not.toContain('0.15 held');
  });

  it('shows the first half alone, and says so, where the tab cannot keep it', async () => {
    const show = vi.fn();
    const t = tab(test5Search(), null, false);
    const one = await clocksPlan(phone(10).io, { cases: TEST5_CASES, hold: false });
    test5Done(t, show)(one, {}, {} as Document);
    expect(t.restarts).toEqual([]);
    expect(show.mock.calls[0]![3]).toMatchObject({
      note: expect.stringContaining('trees=far not run'),
    });
  });

  it('starts again with opaque grass first when the page has none', () => {
    const t = tab('?bench=test5&dynres=0.8');
    speedTest5({ monitor: {} as never, preset: 'MEDIUM', doc: {} as Document }, t);
    expect(new URLSearchParams(t.restarts[0]).get('grass')).toBe('opaque');
    const ok = tab(test5Search());
    speedTest5({ monitor: {} as never, preset: 'MEDIUM', doc: {} as Document }, ok);
    expect(ok.restarts).toEqual([]);
  });

  it('says part 2 of 2 from the first moment of the second page, through its loading', () => {
    const { doc, body } = fakeDoc();
    speedTest5({ monitor: {} as never, preset: 'MEDIUM', doc }, tab(`${test5Search()}&trees=far`));
    expect(body.map((el) => el.textContent)).toEqual([
      `${PART_2_RUNNING}: loading. Keep the phone open`,
    ]);
  });

  it('draws near first while off, and in the order the page asked for while on', () => {
    const calls: boolean[] = [];
    const parts = sceneParts({
      three: { shadowMap: {} } as never,
      scene: new Group(),
      plants: () => [],
      people: () => [],
      scale: () => 1,
      setScale: () => undefined,
      setPost: () => undefined,
      setSimulation: () => undefined,
      setMessages: () => undefined,
      setNearFirst: (on) => void calls.push(on),
    });
    parts.set('drawOrder', false);
    parts.set('drawOrder', true);
    expect(calls).toEqual([true, false]);
  });
});
