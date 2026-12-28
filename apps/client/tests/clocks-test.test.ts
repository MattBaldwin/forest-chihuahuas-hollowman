import { BoxGeometry, Group, InstancedMesh, MeshLambertMaterial } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAP_S,
  CLOCKS_BUDGET_S,
  ROW_S,
  ROW_SETTLE_S,
  SLOW_ROWS,
  FINGER_S,
  KICK_S,
  LOADS,
  START_WATCH_S,
  STEADY,
  STEADY_S,
  backFast,
  fastRun,
  fastScript,
  stepsFromSearch,
  pool,
  runs,
  scriptCut,
  type Bin,
} from '../src/engine/perf/clocks-test';
import { benchModeFromSearch, clocksTestSearch } from '../src/engine/perf/bench-url';
import { frameCap, RenderLoop } from '../src/engine/loop';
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

describe('the clock test (#412, speed test 3)', () => {
  afterEach(() => {
    frameCap.minMs = 0;
    vi.unstubAllGlobals();
  });

  it('starts from the menu as the speed test does, with no bots', () => {
    expect(clocksTestSearch()).toBe('?bench=clocks&dynres=0.8');
    expect(benchModeFromSearch(clocksTestSearch())).toBe('clocks');
    expect(soloBots(clocksTestSearch(), false)).toBe(0);
  });

  it('plans its cases within two minutes, the long watch taking what is left', () => {
    // Every step checks the time left before it starts, waits for the slow state included, and
    // the last watch is cut to it. Without waits, all but that watch take at most:
    const fixed =
      START_WATCH_S +
      LOADS.slice(0, -1).reduce((s, l) => s + l.watch, 0) +
      STEADY.length * (STEADY_S + KICK_S) +
      CAP_S +
      KICK_S +
      FINGER_S +
      SLOW_ROWS.length * (ROW_SETTLE_S + ROW_S);
    expect(fixed).toBeLessThanOrEqual(CLOCKS_BUDGET_S - 25);
    expect(CLOCKS_BUDGET_S).toBeLessThanOrEqual(120);
    expect(LOADS.map((l) => l.seconds)).toEqual([0.1, 0.3, 1]);
    expect(LOADS.at(-1)!.watch).toBe(40);
    expect(STEADY.map((s) => [s.mainMs, s.workerMs])).toEqual([
      [0, 0],
      [2, 0],
      [4, 0],
      [0, 4],
    ]);
    // The slow state starts and ends as is, so a drift shows.
    expect(SLOW_ROWS[0]!.parts).toEqual([]);
    expect(SLOW_ROWS.at(-1)!.parts).toEqual([]);
  });

  it('marks a slow-state row whose script time is back near that of the fast state', () => {
    const seen = [bin(17, 3.2), bin(17, 3.6), bin(17, 3.4), bin(52, 10)];
    expect(fastScript(seen, 30)).toBe(3.4);
    expect(fastScript([bin(52, 10)], 30)).toBe(3.5);
    expect(backFast(bin(40, 4.2), 3.4)).toBe(true);
    expect(backFast(bin(40, 6.1), 3.4)).toBe(false);
  });

  it('runs the steps asked for, all by default', () => {
    expect([...stepsFromSearch(clocksTestSearch())]).toEqual([1, 2, 3, 4, 5, 6]);
    expect([...stepsFromSearch('?bench=clocks&steps=6,1')]).toEqual([6, 1]);
    expect([...stepsFromSearch('?steps=9,x')]).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('tells how long the fast state lasted, and writes the seconds as runs of one state', () => {
    const bins = [bin(17), bin(17), bin(18), bin(52), bin(50), bin(17)];
    expect(fastRun(bins, fast)).toBe(3);
    expect(fastRun([bin(17)], fast)).toBe(1);
    expect(fastRun([bin(50)], fast)).toBe(0);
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

  it('tells the state by script time where frames are capped', () => {
    const seen = [bin(17, 3), bin(17, 3), bin(17, 4), bin(52, 9), bin(52, 10), bin(52, 11)];
    expect(scriptCut(seen, 30)).toBeCloseTo((3 + 10) / 2);
    // Not yet seen both: a middle guess.
    expect(scriptCut([bin(17, 3)], 30)).toBe(6);
  });

  it('caps the loop: a frame sooner than the cap allows is skipped, not drawn', () => {
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    vi.spyOn(performance, 'now').mockReturnValue(0);
    const drawn: number[] = [];
    const loop = new RenderLoop(({ now }) => drawn.push(now));
    loop.start();
    const tick = (now: number) => frames.shift()!(now);
    frameCap.minMs = 1000 / 30;
    for (let i = 1; i <= 6; i++) tick(i * 16.7);
    // At 60 Hz, every other frame.
    expect(drawn.map(Math.round)).toEqual([33, 67, 100]);
    frameCap.minMs = 0;
    for (let i = 7; i <= 8; i++) tick(i * 16.7);
    expect(drawn).toHaveLength(5);
    loop.stop();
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
