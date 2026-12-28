import { BoxGeometry, Group, InstancedMesh, MeshLambertMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import {
  BURSTS,
  CLOCKS_BUDGET_S,
  SLOW_ROWS,
  backFast,
  clocksPlan,
  fastScript,
  pool,
  runs,
  type Bin,
  type ClocksIO,
} from '../src/engine/perf/clocks-test';
import type { ScenePart } from '../src/engine/perf/scene-director';
import { benchModeFromSearch, clocksTestSearch } from '../src/engine/perf/bench-url';
import { soloBots } from '../src/net/solo-bots';
import { LOW_SCALE, TINY_SCALE, sceneParts } from '../src/scenes/scene-parts';

const bin = (frameMs: number, scriptMs = frameMs / 5): Bin => ({
  frameMs,
  scriptMs,
  frames: 30,
  draws: 400,
  tris: 1e6,
});
const fast = (b: Bin) => b.frameMs < 30;

interface Phone {
  /** Seconds from the start until the clocks first come down. */
  dropAt: number;
  /** Seconds a load brings them back up for. */
  backFor: number;
  /** The shortest load that does (s). */
  minLoad: number;
  /** A shader compiled the first time a row switches to it, as a load of this many seconds. */
  compile?: number;
}

/**
 * A simulated phone: fast from the start, slow after `dropAt`, fast again for `backFor` after a
 * load of at least `minLoad`. At a tiny render scale it draws quick frames in either state, so only
 * its script time tells the state there.
 */
function phone(p: Phone) {
  let t = 0;
  let fastUntil = p.dropAt;
  const off = new Set<ScenePart>();
  const compiled = new Set<ScenePart>();
  const log: string[] = [];
  const load = (seconds: number) => {
    if (seconds >= p.minLoad) fastUntil = Math.max(fastUntil, t + p.backFor);
  };
  const io: ClocksIO = {
    nextBin: async () => {
      t += 1;
      const quick = t <= fastUntil;
      const tiny = off.has('tinyScale');
      const script = (quick ? 3.4 : 10) - (off.has('shadows') ? (quick ? 0.6 : 2) : 0);
      return bin(quick ? (tiny ? 8 : 17) : tiny ? 22 : 52, script);
    },
    elapsed: () => t,
    burst: (seconds) => {
      t += seconds;
      load(seconds);
      log.push(`burst ${seconds} at ${Math.round(t)}`);
    },
    setPart: (part, on) => {
      if (on) off.delete(part);
      else {
        off.add(part);
        if (p.compile && (part === 'alphaCut' || part === 'coverPlain') && !compiled.has(part)) {
          compiled.add(part);
          load(p.compile);
        }
      }
    },
    say: () => undefined,
    fingerStart: () => undefined,
    fingerStop: () => 42,
  };
  return { io, log, parts: off };
}

describe('the clock test (#412, speed test 3)', () => {
  it('starts from the menu as the speed test does, with no bots', () => {
    expect(clocksTestSearch()).toBe('?bench=clocks&dynres=0.8');
    expect(benchModeFromSearch(clocksTestSearch())).toBe('clocks');
    expect(soloBots(clocksTestSearch(), false)).toBe(0);
  });

  const phones: Phone[] = [];
  for (const dropAt of [12, 25, 45])
    for (const backFor of [15, 30])
      for (const minLoad of [0.1, 0.3, 1, 5])
        for (const compile of [undefined, 1]) phones.push({ dropAt, backFor, minLoad, compile });

  it.each(phones)(
    'on a simulated phone (drops at $dropAt s, back for $backFor s after $minLoad s, compile $compile): every slow row filled in the slow state, within 170 s',
    async (p) => {
      const { io, parts } = phone(p);
      const r = await clocksPlan(io);
      expect(r.seconds).toBeLessThanOrEqual(CLOCKS_BUDGET_S);
      expect(r.start.dropAt).toBe(p.dropAt);
      expect(r.start.backBySelf).toBe(false);
      // Every row measured, in the slow state, its switches given back.
      expect(r.rows).toHaveLength(SLOW_ROWS.length);
      for (const row of r.rows) {
        expect(row.bin, row.label).not.toBeNull();
        expect(row.fast, row.label).toBeUndefined();
        expect(row.bin!.scriptMs, row.label).toBeGreaterThan(5);
      }
      expect(parts.size).toBe(0);
      // A compile that brings the clocks up is caught, and its rows measured again after the drop.
      if (p.compile && p.compile >= p.minLoad)
        expect(r.rows.filter((x) => x.again).map((x) => x.label)).toContain('Leaves cut at alpha');
      // The bursts: those too short have no effect, the others last as long as the phone says.
      for (const b of r.bursts) {
        if (b.skipped) continue;
        expect(b.back, `${b.seconds}`).toBe(b.seconds >= p.minLoad);
        if (!b.back) continue;
        // Until the drop; a watch the time left cuts short says it was still fast.
        if (b.stillFast) expect(b.fastFor, `${b.seconds}`).toBeLessThanOrEqual(p.backFor);
        else expect(Math.abs(b.fastFor - p.backFor), `${b.seconds}`).toBeLessThanOrEqual(1);
      }
      // What the phone itself takes least time for always runs.
      if (p.minLoad >= 1) expect(r.bursts.every((b) => !b.skipped)).toBe(true);
    },
  );

  it('measures a row again if its first measure caught the fast state, else marks it', async () => {
    const { io } = phone({ dropAt: 12, backFor: 30, minLoad: 1, compile: 1 });
    const r = await clocksPlan(io);
    const again = r.rows.filter((x) => x.again);
    expect(again.length).toBeGreaterThan(0);
    for (const x of again) expect(x.fast).toBeUndefined();
    // With no time to wait for the drop, it stays marked.
    const short = await clocksPlan(phone({ dropAt: 12, backFor: 30, minLoad: 1, compile: 1 }).io, {
      budget: 45,
    });
    expect(short.rows.some((x) => x.fast)).toBe(true);
  });

  it('stays within the budget on a phone that never slows, and says so', async () => {
    const { io } = phone({ dropAt: 1e9, backFor: 0, minLoad: 99 });
    const r = await clocksPlan(io);
    expect(r.seconds).toBeLessThanOrEqual(CLOCKS_BUDGET_S);
    expect(r.start.dropAt).toBeNull();
    expect(r.bursts.map((b) => b.skipped)).toEqual(BURSTS.map(() => 'no time'));
  });

  it('writes the seconds as runs of one state', () => {
    const bins = [bin(17), bin(17), bin(18), bin(52), bin(50), bin(17)];
    // Medians by nearest rank, as everywhere in the perf tools.
    expect(runs(bins, fast)).toBe('17·3.4 ×3 › 50·10.0 ×2 › 17·3.4 ×1');
    expect(runs([], fast)).toBe('–');
    expect(pool(bins.slice(0, 3))).toEqual({
      frameMs: 17,
      scriptMs: 3.4,
      frames: 90,
      draws: 400,
      tris: 1e6,
    });
    expect(pool([])).toBeNull();
  });

  it('tells a row measured with the clocks back up by its script time', () => {
    const seen = [bin(17, 3.2), bin(17, 3.6), bin(17, 3.4), bin(52, 10)];
    expect(fastScript(seen, 30)).toBe(3.4);
    expect(fastScript([bin(52, 10)], 30)).toBe(3.5);
    expect(backFast(bin(40, 4.2), 3.4)).toBe(true);
    expect(backFast(bin(40, 6.1), 3.4)).toBe(false);
  });

  it('switches the slow state rows on and off without changing what the forest set', () => {
    let scale = 0.8;
    const leaves = new MeshLambertMaterial({ alphaTest: 0.5, alphaToCoverage: true });
    const cover = new InstancedMesh(new BoxGeometry(1, 0.5, 1), leaves, 100);
    const tree = new InstancedMesh(new BoxGeometry(1, 12, 1), leaves, 100);
    cover.count = 60;
    tree.count = 40;
    cover.receiveShadow = true;
    const plants = new Group().add(cover, tree);
    const parts = sceneParts({
      three: { shadowMap: { autoUpdate: true, needsUpdate: false } } as never,
      scene: new Group().add(plants),
      plants: () => [plants],
      people: () => [],
      scale: () => scale,
      setScale: (s) => void (scale = s),
      setPost: () => undefined,
      setSimulation: () => undefined,
      setMessages: () => undefined,
    });
    for (const [part, to] of [
      ['lowScale', LOW_SCALE],
      ['tinyScale', TINY_SCALE],
    ] as const) {
      parts.set(part, false);
      expect(scale).toBe(to);
      parts.set(part, true);
      expect(scale).toBe(0.8);
    }

    const draw = (m: InstancedMesh) => {
      m.onBeforeRender(...([] as unknown as Parameters<InstancedMesh['onBeforeRender']>));
      const drawn = m.count;
      m.onAfterRender(...([] as unknown as Parameters<InstancedMesh['onAfterRender']>));
      return drawn;
    };
    parts.set('plantsHalf', false);
    expect([draw(cover), draw(tree)]).toEqual([30, 20]);
    expect([cover.count, tree.count]).toEqual([60, 40]);
    cover.count = 41; // the forest sets its own count as it walks
    expect(draw(cover)).toBe(21);
    parts.set('plantsHalf', true);
    expect(draw(cover)).toBe(41);
    cover.count = 60;

    parts.set('coverQuarter', false);
    parts.set('treesHalf', false);
    expect([draw(cover), draw(tree)]).toEqual([15, 20]);
    parts.set('treesHalf', true);
    parts.set('coverQuarter', true);
    expect([draw(cover), draw(tree)]).toEqual([60, 40]);

    parts.set('coverPlain', false);
    expect(cover.material).not.toBe(leaves);
    expect(cover.material).toMatchObject({ alphaTest: 0.5, alphaToCoverage: true });
    expect(cover.receiveShadow).toBe(false);
    expect(tree.material).toBe(leaves);
    parts.set('coverPlain', true);
    expect(cover.material).toBe(leaves);
    expect(cover.receiveShadow).toBe(true);

    const version = leaves.version;
    parts.set('alphaCut', false);
    expect(leaves.alphaToCoverage).toBe(false);
    parts.set('alphaCut', true);
    expect(leaves.alphaToCoverage).toBe(true);
    expect(leaves.version).toBeGreaterThan(version); // recompiled
  });
});
