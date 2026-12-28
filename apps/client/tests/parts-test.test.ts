import { BoxGeometry, Group, Mesh, SkinnedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import {
  PART_CASES,
  compareParts,
  countUploads,
  partsSeconds,
  perSecond,
  summariseParts,
  verdict,
  type PartFrame,
  type PartRow,
} from '../src/engine/perf/parts-test';
import { pageSearch, startWith } from '../src/page-search';
import { speedTestSearch } from '../src/engine/perf/bench-url';
import { benchModeFromSearch, speedTestUrl } from '../src/engine/perf/bench-url';
import { soloBots } from '../src/net/solo-bots';
import { isGroundCover, sceneParts } from '../src/scenes/scene-parts';

const frame = (frameMs: number, uploadBytes = 0): PartFrame => ({
  frameMs,
  scriptMs: frameMs / 4,
  drawCalls: 100,
  triangles: 1000,
  uploadBytes,
  gpuMs: null,
  messagesMs: 1,
});

describe('the speed test (#412)', () => {
  it('starts from its own URL, the scale pinned, with no bots', () => {
    expect(speedTestUrl(0.8, '/')).toBe('/?bench=parts&dynres=0.8');
    expect(benchModeFromSearch('?bench=parts')).toBe('parts');
    expect(soloBots('?bench=parts', false)).toBe(0);
    expect(soloBots('?bench=1', false)).toBeGreaterThan(0);
  });

  it('switches every part off once, each after its own block of everything on, in under 2.5 minutes', () => {
    for (const part of [
      'shadows',
      'groundCover',
      'trees',
      'people',
      'post',
      'interface',
      'simulation',
      'messages',
      'halfResolution',
      'uiFrozen',
      'touchHidden',
      'cardsHidden',
      'touchAlways',
      'heat',
    ] as const)
      expect(PART_CASES.filter((c) => c === part)).toHaveLength(1);
    // The four fast on the phone in the first version are not neighbours any more.
    const at = (['post', 'interface', 'simulation', 'messages'] as const).map((c) =>
      PART_CASES.indexOf(c),
    );
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThan(1);
    // Loading the game takes some 10-20 s more on a phone.
    expect(partsSeconds()).toBeLessThanOrEqual(135);
  });

  it('reads its start options from window.fchSearch before the address', () => {
    const g = globalThis as { fchSearch?: string };
    expect(pageSearch()).toBe(globalThis.location?.search ?? '');
    g.fchSearch = '?bench=parts&dynres=0.8';
    try {
      expect(pageSearch()).toBe('?bench=parts&dynres=0.8');
    } finally {
      delete g.fchSearch;
    }
  });

  it('starts from the menu at the same address, its options kept for the tab until the menu', () => {
    const kept = new Map<string, string>();
    const g = globalThis as { sessionStorage?: unknown };
    const was = g.sessionStorage;
    g.sessionStorage = {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    };
    try {
      let reloads = 0;
      startWith(speedTestSearch(), () => reloads++);
      expect(reloads).toBe(1);
      expect(pageSearch()).toBe('?bench=parts&dynres=0.8');
      expect(benchModeFromSearch(pageSearch())).toBe('parts');
      startWith(null, () => reloads++);
      expect(reloads).toBe(2);
      expect(pageSearch()).toBe(globalThis.location?.search ?? '');
    } finally {
      g.sessionStorage = was;
    }
  });

  it('compares each case with its own block, and says which explanation the numbers fit', () => {
    const row = (part: string, medianMs: number): PartRow =>
      summariseParts(new Map([[part, Array.from({ length: 20 }, () => frame(medianMs))]]))[0]!;
    const rows = (cases: Record<string, [number, number]>) =>
      Object.entries(cases).flatMap(([c, [base, run]]) => [row(`base:${c}`, base), row(c, run)]);
    // A: hiding or freezing the interface saves time against its own block.
    const a = compareParts(
      rows({
        post: [50, 48],
        interface: [52, 17],
        uiFrozen: [51, 18],
        simulation: [50, 50],
        messages: [50, 49],
        heat: [52, 51],
      }),
    );
    expect(a.find((c) => c.part === 'interface')!.saved).toBeCloseTo(35 / 52);
    expect(verdict(a, [60, 52, 51, 52, 50, 52]).fits).toBe('A');
    // B: just after a full load the phone is faster; the cases are no faster than their blocks.
    const b = compareParts(
      rows({
        post: [50, 48],
        interface: [52, 50],
        uiFrozen: [51, 50],
        simulation: [50, 50],
        messages: [50, 49],
        heat: [52, 51],
      }),
    );
    expect(verdict(b, [60, 17, 18, 17, 17, 19, 30]).fits).toBe('B');
    expect(verdict(b, [60, 52, 51, 52, 50, 52]).fits).toBe('unclear');
  });

  it('gives the frame time second by second', () => {
    const frames = [
      { at: 0.1, frameMs: 100 },
      { at: 0.5, frameMs: 50 },
      { at: 0.9, frameMs: 60 },
      { at: 1.2, frameMs: 17 },
    ];
    expect(perSecond(frames, 3)).toEqual([60, 17, 0]);
  });

  it('gives each case its median, slowest 5 % and mean upload', () => {
    const frames = new Map<string, PartFrame[]>([
      [
        'base:trees',
        [
          ...Array.from({ length: 90 }, () => frame(20)),
          ...Array.from({ length: 10 }, () => frame(50, 4096)),
        ],
      ],
      ['trees', Array.from({ length: 10 }, () => frame(10))],
    ]);
    const [all, trees] = summariseParts(frames);
    expect(all!.medianMs).toBe(20);
    expect(all!.slowMs).toBe(50);
    expect(all!.uploadKb).toBeCloseTo((10 * 4) / 100);
    expect(all!.label).toBe('Everything on');
    expect(trees!.medianMs).toBe(10);
    expect(all!.longestMs).toBe(50);
    expect(all!.messagesMs).toBe(1);
    expect(all!.ticksPerS).toBeNull();
  });

  it('gives the simulation worker its time a tick and its ticks a second', () => {
    const report = { ticks: 30, mean: 2, p50: 2, p95: 3, max: 4, systems: [] };
    const [row] = summariseParts(
      new Map([['all', [frame(20)]]]),
      new Map([['all', [report, { ...report, mean: 4 }]]]),
      4,
      30,
    );
    expect(row!.simTickMs).toBe(3);
    expect(row!.ticksPerS).toBe(15);
  });

  it('counts the bytes sent to the GPU, and starts again from nothing when read', () => {
    const calls: string[] = [];
    const gl = {
      bufferData: () => calls.push('bufferData'),
      bufferSubData: () => calls.push('bufferSubData'),
      texSubImage2D: () => calls.push('texSubImage2D'),
    } as unknown as WebGL2RenderingContext;
    const uploads = countUploads(gl);
    gl.bufferData(0, new Float32Array(10), 0);
    gl.bufferSubData(0, 0, new Float32Array(100), 0, 25);
    gl.texSubImage2D(0, 0, 0, 0, 2, 2, 0, 0, new Uint8Array(16));
    expect(calls).toEqual(['bufferData', 'bufferSubData', 'texSubImage2D']);
    expect(uploads.take()).toBe(40 + 100 + 16);
    expect(uploads.take()).toBe(0);
  });

  it('tells ground cover from trees by height, and hides and restores a whole person', () => {
    const fern = new Mesh(new BoxGeometry(1, 0.8, 1));
    const tree = new Mesh(new BoxGeometry(2, 12, 2));
    expect(isGroundCover(fern)).toBe(true);
    expect(isGroundCover(tree)).toBe(false);
    const plants = new Group().add(fern, tree);
    const person = new Group().add(new Mesh(new BoxGeometry()));
    const extra = new SkinnedMesh(new BoxGeometry());
    const scene = new Group().add(plants, person, extra);
    const parts = sceneParts({
      three: { shadowMap: { autoUpdate: true, needsUpdate: false } } as never,
      scene,
      plants: () => [plants],
      people: () => [person],
      scale: () => 0.8,
      setScale: () => undefined,
      setPost: () => undefined,
      setSimulation: () => undefined,
      setMessages: () => undefined,
    });
    parts.set('groundCover', false);
    expect(fern.layers.mask).toBe(0);
    expect(tree.layers.mask).not.toBe(0);
    parts.set('groundCover', true);
    expect(fern.layers.mask).toBe(1);
    parts.set('people', false);
    expect(person.children[0]!.layers.mask).toBe(0);
    expect(extra.layers.mask).toBe(0);
    parts.set('people', true);
    expect(person.children[0]!.layers.mask).toBe(1);
    expect(extra.layers.mask).toBe(1);
  });
});
