import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BenchResult } from '../../../apps/client/src/engine/perf/bench-results';
import { GLOBAL_BUDGETS } from '../../../apps/client/src/engine/perf/budgets';
import { issueFor } from '../src/debt-issues';
import { PHONE_GPU, newPage } from '../src/render-bench';
import { PHONE_RUN, SOFTWARE_RUN, uploadRows } from '../src/upload-rows';

const summary = (frames: number, worst: number) => ({
  frames,
  calls: { total: 10 * frames, mean: 10, worst: 20 },
  bytes: { total: 1000 * frames, mean: 1000, worst },
});
const path = {
  uploads: summary(51, 355_000),
  uploadsAtCamp: summary(9, 4_910_172),
} as unknown as BenchResult;

describe('the path upload rows, flown both ways (#444)', () => {
  it('keeps the software rows as they were: same ids, labels and budgets', () => {
    const rows = uploadRows(path, SOFTWARE_RUN);
    expect(rows.map((r) => [r.id, r.label])).toEqual([
      [
        'path.uploads.callsMean',
        'Path uploads: calls per frame, mean over 51 frames of the flight',
      ],
      ['path.uploads.callsWorst', 'Path uploads: calls in the worst frame'],
      [
        'path.uploads.bytesMean',
        'Path uploads: bytes per frame, mean over 51 frames of the flight',
      ],
      ['path.uploads.bytesWorst', 'Path uploads: bytes in the worst frame'],
      ['path.uploadsAtCamp.callsWorst', 'Uploads round the camp: calls in the worst of 9 frames'],
      ['path.uploadsAtCamp.bytesWorst', 'Uploads round the camp: bytes in the worst of 9 frames'],
    ]);
  });

  it("gates the phone's rows on the same budgets, under ids of their own with no debt", () => {
    const soft = uploadRows(path, SOFTWARE_RUN);
    const phone = uploadRows(path, PHONE_RUN);
    expect(phone.map((r) => r.id)).toEqual(soft.map((r) => r.id.replace(/^path\./, 'pathPhone.')));
    expect(phone.map((r) => r.budget)).toEqual(soft.map((r) => r.budget));
    expect(phone.find((r) => r.id === 'pathPhone.uploadsAtCamp.bytesWorst')!.budget).toBe(
      GLOBAL_BUDGETS.pathUploads.bytesWorst,
    );
    for (const r of phone) expect(r.label).toMatch(/\(phone's GPU name: warm-up on\)$/);
    // No recorded debt covers them: they gate against the budget itself.
    const debt = JSON.parse(
      readFileSync(new URL('../known-debt.json', import.meta.url), 'utf8'),
    ) as { entries: { id: string }[] };
    expect(debt.entries.filter((e) => e.id.startsWith('pathPhone.'))).toEqual([]);
    // The debt on the software camp row stays where it is.
    expect(debt.entries.map((e) => e.id)).toContain('path.uploadsAtCamp.bytesWorst');
    expect(issueFor('pathPhone.uploadsAtCamp.bytesWorst').issue).toBe('#444');
    expect(issueFor('pathPhone.uploads.bytesWorst').issue).toBe('#412');
  });

  it('has no rows for a path not flown', () => {
    expect(uploadRows(null, PHONE_RUN)).toEqual([]);
  });
});

describe("the phone's GPU name (#444)", () => {
  let browser: Awaited<ReturnType<typeof chromium.launch>>;
  beforeAll(async () => {
    browser = await chromium.launch({
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
  });
  afterAll(async () => {
    await browser?.close();
  });

  const names = async (phoneGpu: boolean) => {
    const page = await newPage(browser, { phoneGpu });
    const out = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')!;
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
        vendor: String(gl.getParameter(info ? info.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
      };
    });
    await page.context().close();
    return out;
  };
  // The client's test for a software renderer (apps/client engine/shader-warmup.ts).
  const software = /swiftshader|llvmpipe|softpipe|software/i;

  it('is what WebGL reports, so the game does not take it for a software renderer', async () => {
    const phone = await names(true);
    expect(phone).toEqual(PHONE_GPU);
    expect(software.test(phone.renderer)).toBe(false);
  });

  it('is left alone for the software run', async () => {
    const plain = await names(false);
    expect(software.test(plain.renderer)).toBe(true);
  });
});
