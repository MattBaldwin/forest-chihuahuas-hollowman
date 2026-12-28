import { BoxGeometry, Group, Mesh, SkinnedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import {
  PART_CASES,
  PART_RECORD_S,
  PART_SWITCH_S,
  PARTS_SETTLE_S,
  countUploads,
  summariseParts,
  type PartCase,
  type PartFrame,
} from '../src/engine/perf/parts-test';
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

  it('switches every part off once, between everything on at the start and the end, in about a minute', () => {
    expect(PART_CASES[0]).toBe('all');
    expect(PART_CASES.at(-1)).toBe('all-again');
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
    ] as const)
      expect(PART_CASES.filter((c) => c === part)).toHaveLength(1);
    const seconds = PARTS_SETTLE_S + PART_CASES.length * (PART_SWITCH_S + PART_RECORD_S);
    expect(seconds).toBeLessThanOrEqual(80);
  });

  it('gives each case its median, slowest 5 % and mean upload', () => {
    const frames = new Map<PartCase, PartFrame[]>([
      [
        'all',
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
