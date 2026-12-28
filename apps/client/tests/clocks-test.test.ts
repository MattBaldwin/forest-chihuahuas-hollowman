import { readFileSync } from 'node:fs';
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Scene,
} from 'three';
import { overlayQuery } from '../src/engine/perf/overlay-query';
import { gameLoadStages } from '../src/engine/perf/load-marks';
import { describe, expect, it } from 'vitest';
import {
  AFTER_HOLD_S,
  AS_IS,
  CLOCKS_BUDGET_S,
  HOLD_S,
  SLOW_CASES,
  SLOW_ROWS,
  VisibleClock,
  backFast,
  clocksPlan,
  fastScript,
  openingText,
  pool,
  runs,
  type Bin,
  type ClocksIO,
} from '../src/engine/perf/clocks-test';
import type { ScenePart } from '../src/engine/perf/scene-director';
import { benchModeFromSearch, clocksTestSearch } from '../src/engine/perf/bench-url';
import { soloBots } from '../src/net/solo-bots';
import { LOW_SCALE, TINY_SCALE, sceneParts, still } from '../src/scenes/scene-parts';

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
  /** A shader compiled the first time a switch is used, as a load of this many seconds. */
  compile?: number;
  /** Seconds of light frames (0.15) in the slow state that bring the clocks back by themselves. */
  lightBack?: number;
  /** Something else (a notification) brings the clocks up at this second, for `backFor`. */
  blipAt?: number;
  /** Seconds the page is hidden, from this many seconds in. */
  hide?: { at: number; for: number };
}

const COMPILES: readonly ScenePart[] = ['shading', 'plantsStill'];

/**
 * A simulated phone: fast from the start, slow after `dropAt`, fast again for `backFor` after a
 * load of at least `minLoad`. At a tiny render scale it draws quick frames in either state, so only
 * its script time tells the state there.
 */
function phone(p: Phone) {
  let t = 0;
  let hidden = 0;
  let fastUntil = p.dropAt;
  let light = 0;
  const off = new Set<ScenePart>();
  const compiled = new Set<ScenePart>();
  /** When each compile came, seconds. */
  const compiles: number[] = [];
  const load = (seconds: number) => {
    if (seconds >= p.minLoad) fastUntil = Math.max(fastUntil, t + p.backFor);
  };
  const io: ClocksIO = {
    nextBin: async () => {
      if (p.hide && t >= p.hide.at && !hidden) hidden = p.hide.for; // no frames meanwhile
      t += 1;
      if (p.blipAt !== undefined && t >= p.blipAt && t < p.blipAt + 1) load(p.minLoad);
      const quick = t <= fastUntil;
      const tiny = off.has('tinyScale');
      light = tiny && !quick ? light + 1 : 0;
      if (p.lightBack && light >= p.lightBack) load(p.minLoad);
      // Skipping the draws takes the draw calls' own script time away too, in either state.
      const script =
        (quick ? 3.4 : 10) -
        (off.has('shadows') ? (quick ? 0.6 : 2) : 0) -
        (off.has('draws') ? (quick ? 0.5 : 6) : 0);
      return bin(quick ? (tiny ? 8 : 17) : tiny ? 22 : 52, script);
    },
    elapsed: () => t,
    hidden: () => hidden,
    frames: async (n) => void (t += n / 30),
    setPart: (part, on) => {
      if (on) off.delete(part);
      else {
        off.add(part);
        if (p.compile && COMPILES.includes(part) && !compiled.has(part)) {
          compiled.add(part);
          compiles.push(t);
          load(p.compile);
        }
      }
    },
    say: () => undefined,
  };
  return { io, compiles, parts: off };
}

describe('the clock test (#412, speed test 4)', () => {
  it('starts from the menu as the speed test does, with no bots', () => {
    expect(clocksTestSearch()).toBe('?bench=clocks&dynres=0.8');
    expect(benchModeFromSearch(clocksTestSearch())).toBe('clocks');
    expect(soloBots(clocksTestSearch(), false)).toBe(0);
  });

  it('has "as is" before every case and after the last', () => {
    expect(SLOW_ROWS).toHaveLength(SLOW_CASES.length * 2 + 1);
    SLOW_ROWS.forEach((row, i) => expect(row.label === AS_IS, row.label).toBe(i % 2 === 0));
    // Every case but the overlay's query at 0.15, beside 0.15 with the same draws.
    for (const c of SLOW_CASES.slice(0, -1)) expect(c.parts[0], c.label).toBe('tinyScale');
    expect(SLOW_CASES.at(-1)!.parts).toEqual(['gpuQuery']);
  });

  const phones: Phone[] = [];
  for (const dropAt of [12, 25, 45])
    for (const backFor of [15, 30])
      for (const minLoad of [0.1, 0.3, 1, 5])
        for (const compile of [undefined, 1]) phones.push({ dropAt, backFor, minLoad, compile });

  it.each(phones)(
    'on a simulated phone (drops at $dropAt s, back for $backFor s after $minLoad s, compile $compile): every switch used before the slow part, every row in the slow state, within 170 s',
    async (p) => {
      const { io, parts, compiles } = phone(p);
      const r = await clocksPlan(io);
      expect(r.seconds).toBeLessThanOrEqual(CLOCKS_BUDGET_S);
      // Every compile in the warming, none after: a compile that raises the clocks does it at the
      // start, which then drops later.
      expect(compiles.every((at) => at <= r.warmS)).toBe(true);
      const raised = p.compile !== undefined && p.compile >= p.minLoad;
      expect(r.start.dropAt).toBe(raised ? Math.max(p.dropAt, p.backFor) : p.dropAt);
      expect(r.start.backBySelf).toBe(false);
      // Every row measured, in the slow state, at once; its switches given back.
      expect(r.rows).toHaveLength(SLOW_ROWS.length);
      for (const row of r.rows) {
        expect(row.bin, row.label).not.toBeNull();
        expect(row.fast, row.label).toBeUndefined();
        expect(row.again, row.label).toBeUndefined();
        if (row.label !== '0.15, draws skipped')
          expect(row.bin!.scriptMs, row.label).toBeGreaterThan(5);
      }
      expect(parts.size).toBe(0);
      // The hold: no light frame brings this phone back.
      expect(r.hold.skipped).toBeUndefined();
      expect(r.hold.bins).toHaveLength(HOLD_S);
      expect(r.hold.backAt).toBeNull();
      expect(r.hold.afterFast).toBe(0);
    },
  );

  it.each([3, 12])(
    'on a phone that a light frame brings back after %i s, says when, and whether it held as is',
    async (lightBack) => {
      const r = await clocksPlan(phone({ dropAt: 20, backFor: 30, minLoad: 1, lightBack }).io);
      expect(r.hold.backAt).toBe(lightBack); // the second after the one that brought it back
      expect(r.hold.afterFast).toBe(AFTER_HOLD_S);
      expect(r.seconds).toBeLessThanOrEqual(CLOCKS_BUDGET_S);
    },
  );

  it('waits while the page is hidden, and says how long', async () => {
    const r = await clocksPlan(
      phone({ dropAt: 12, backFor: 15, minLoad: 1, hide: { at: 30, for: 2400 } }).io,
    );
    expect(r.hiddenS).toBe(2400);
    expect(r.seconds).toBeLessThanOrEqual(CLOCKS_BUDGET_S);
    expect(r.rows.every((x) => x.bin)).toBe(true);
    expect(r.hold.skipped).toBeUndefined();
  });

  it('counts time on the page shown only', () => {
    let now = 1000;
    const doc = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState };
    doc.visibilityState = 'visible';
    let shown = 0;
    const clock = new VisibleClock(
      doc as unknown as Document,
      () => now,
      () => void shown++,
    );
    now += 10_000;
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    now += 2_400_000;
    expect(clock.hidden()).toBe(2400);
    expect(clock.elapsed()).toBe(10);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    now += 5000;
    expect([clock.elapsed(), clock.hidden(), shown]).toEqual([15, 2400, 1]);
  });

  it('measures a row again if its first measure caught the fast state, else marks it', async () => {
    // Something else brings the clocks up for 10 s while the rows are measured.
    const p = { dropAt: 12, backFor: 10, minLoad: 1, blipAt: 20 };
    const r = await clocksPlan(phone(p).io);
    const again = r.rows.filter((x) => x.again);
    expect(again.length).toBeGreaterThan(0);
    for (const x of again) expect(x.fast).toBeUndefined();
    // With no time to wait for the drop, it stays marked.
    const short = await clocksPlan(phone(p).io, { budget: 55 });
    expect(short.rows.some((x) => x.fast)).toBe(true);
  });

  it('stays within the budget on a phone that never slows, and says so', async () => {
    const { io } = phone({ dropAt: 1e9, backFor: 0, minLoad: 99 });
    const r = await clocksPlan(io);
    expect(r.seconds).toBeLessThanOrEqual(CLOCKS_BUDGET_S);
    expect(r.start.dropAt).toBeNull();
    expect(r.hold.skipped).toBe('no time');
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

  it('drops the draws, plains the whole scene and asks the GPU each time, and gives each back', () => {
    const calls: string[] = [];
    class Gl {
      drawElements() {
        calls.push('elements');
      }
      drawArraysInstanced() {
        calls.push('instanced');
      }
    }
    const gl = new Gl();
    const scene = new Scene();
    const parts = sceneParts({
      three: { shadowMap: {}, getContext: () => gl } as never,
      scene,
      plants: () => [],
      people: () => [],
      scale: () => 1,
      setScale: () => undefined,
      setPost: () => undefined,
      setSimulation: () => undefined,
      setMessages: () => undefined,
    });
    parts.set('draws', false);
    gl.drawElements();
    gl.drawArraysInstanced();
    expect(calls).toEqual([]);
    parts.set('draws', true);
    gl.drawElements();
    gl.drawArraysInstanced();
    expect(calls).toEqual(['elements', 'instanced']);
    expect(Object.keys(gl)).toEqual([]); // the context's own calls again

    parts.set('shading', false);
    expect(scene.overrideMaterial).toBeInstanceOf(MeshBasicMaterial);
    parts.set('shading', true);
    expect(scene.overrideMaterial).toBeNull();

    expect(overlayQuery.cached).toBe(true);
    parts.set('gpuQuery', false);
    expect(overlayQuery.cached).toBe(false);
    parts.set('gpuQuery', true);
    expect(overlayQuery.cached).toBe(true);
  });

  it('stills the plants and halves their triangles, and gives each back as it was', () => {
    const wind =
      'float sway = sin( ltTime );\n  transformed.xz += aWind * ( vec2( 0.07 ) * sway );';
    const leaves = new MeshLambertMaterial();
    leaves.onBeforeCompile = (shader) => void (shader.vertexShader += wind);
    leaves.customProgramCacheKey = () => 'look-trial|leaves';
    const own = { compile: leaves.onBeforeCompile, key: leaves.customProgramCacheKey };
    const geometry = new BoxGeometry(1, 1, 1); // 36 indices, 12 triangles
    const plants = new Group().add(new InstancedMesh(geometry, leaves, 4));
    const parts = sceneParts({
      three: { shadowMap: {} } as never,
      scene: new Group().add(plants),
      plants: () => [plants],
      people: () => [],
      scale: () => 1,
      setScale: () => undefined,
      setPost: () => undefined,
      setSimulation: () => undefined,
      setMessages: () => undefined,
    });
    const compiled = () => {
      const shader = { vertexShader: '', fragmentShader: '', uniforms: {} };
      leaves.onBeforeCompile(shader as never, null as never);
      return shader.vertexShader;
    };
    const version = leaves.version;
    parts.set('plantsStill', false);
    expect(compiled()).toContain('transformed.xz += 0.0 * aWind *');
    expect(compiled()).not.toContain('xz += aWind');
    expect(leaves.customProgramCacheKey()).toBe('look-trial|leaves|still');
    expect(leaves.version).toBeGreaterThan(version);
    parts.set('plantsStill', true);
    expect(compiled()).toBe(wind);
    expect([leaves.onBeforeCompile, leaves.customProgramCacheKey]).toEqual([own.compile, own.key]);

    // The forest's own wind is what it takes out: if that line changes, this row would do nothing.
    const material = readFileSync(
      new URL('../src/scenes/look-trial/material.ts', import.meta.url),
      'utf8',
    );
    expect(still(material)).not.toBe(material);

    parts.set('plantTrisHalf', false);
    expect(geometry.drawRange).toEqual({ start: 0, count: 18 });
    parts.set('plantTrisHalf', true);
    expect(geometry.drawRange).toEqual({ start: 0, count: Infinity });
  });

  it('writes the opening as steps from the tap, in time order, and the total', () => {
    const marks: Record<string, number> = {
      'fch:game:tap': 900,
      'fch:game:load-start': 1000,
      'fch:game:connected': 1400,
      'fch:game:worldgen': 3100,
      'fch:game:assets': 4000,
      'fch:game:trial-built': 12_200,
      'fch:game:controls': 12_300,
      'fch:game:first-frame': 14_000,
      'fch:game:can-move': 19_400,
    };
    const read = (m: Record<string, number>) =>
      gameLoadStages((name) => (m[name] === undefined ? [] : [{ startTime: m[name]! }]));
    expect(read(marks)).toEqual({
      fromTap: true,
      totalMs: 18_500,
      stages: [
        { name: 'connected', stepMs: 500 },
        { name: 'world', stepMs: 1700 },
        { name: 'files', stepMs: 900 },
        { name: 'trial built', stepMs: 8200 },
        { name: 'controls', stepMs: 100 },
        { name: 'first frame', stepMs: 1700 },
        { name: 'can move', stepMs: 5400 },
      ],
    });
    expect(openingText(read(marks))).toBe(
      'tap › connected 0.5 › world 1.7 › files 0.9 › trial built 8.2 › controls 0.1 › first frame 1.7 › can move 5.4 · total 18.5 s',
    );
    // No tap marked (a game started another way), and an earlier game's trial mark: left out.
    const untapped: Record<string, number> = { ...marks, 'fch:game:trial-built': 500 };
    delete untapped['fch:game:tap'];
    expect(openingText(read(untapped))).toBe(
      'load start › connected 0.4 › world 1.7 › files 0.9 › controls 8.3 › first frame 1.7 › can move 5.4 · total 18.4 s',
    );
    expect(openingText(read({}))).toBe('not marked');
  });
});
