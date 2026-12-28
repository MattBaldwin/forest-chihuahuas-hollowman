/** The fence the loading screen waits on after the game's first frame (#353). */
import { describe, expect, it, vi } from 'vitest';
import { CAUGHT_UP_CAP_MS, GpuCaughtUp, type FenceGl } from '../src/engine/gpu-caught-up';

const SIGNALED = 0x9119;
const UNSIGNALED = 0x9118;

/** A WebGL 2 stand-in whose fence passes at `passesAt` ms (never, when undefined). */
function gpu(clock: { t: number }, passesAt?: number) {
  const state = { lost: false, fences: 0, deleted: 0, flushed: 0 };
  const gl: FenceGl = {
    fenceSync: () => (state.fences++, {} as WebGLSync),
    getSyncParameter: () => (passesAt !== undefined && clock.t >= passesAt ? SIGNALED : UNSIGNALED),
    deleteSync: () => void state.deleted++,
    flush: () => void state.flushed++,
    isContextLost: () => state.lost,
  };
  return { gl, state };
}

/** Polls once a frame of `frameMs` until it answers; the answer and when. */
function run(fence: GpuCaughtUp, clock: { t: number }, frameMs: number) {
  for (let i = 0; i < 1000; i++) {
    clock.t += frameMs;
    const answer = fence.poll();
    if (answer) return { answer, at: clock.t };
  }
  return { answer: null, at: clock.t };
}

describe('GpuCaughtUp (#353)', () => {
  it('answers once the GPU has passed the fence, flushed so that it gets there', () => {
    const clock = { t: 0 };
    const { gl, state } = gpu(clock, 400);
    const fence = new GpuCaughtUp(gl, () => clock.t);
    expect(fence.poll()).toBeNull(); // not started
    fence.start();
    expect(state.flushed).toBe(1);
    expect(run(fence, clock, 52)).toEqual({ answer: 'signalled', at: 416 });
    expect(state.deleted).toBe(1);
    expect(fence.poll()).toBe('signalled'); // stays answered
  });

  it('gives up after the cap when the fence never passes, so the screen still goes', () => {
    const clock = { t: 0 };
    const { gl } = gpu(clock);
    const fence = new GpuCaughtUp(gl, () => clock.t);
    fence.start();
    const { answer, at } = run(fence, clock, 52);
    expect(answer).toBe('gave-up');
    expect(at).toBeGreaterThanOrEqual(CAUGHT_UP_CAP_MS);
    expect(at).toBeLessThan(CAUGHT_UP_CAP_MS + 52);
  });

  it('answers at once when the context is lost, before or while it waits', () => {
    const clock = { t: 0 };
    const waiting = gpu(clock);
    const fence = new GpuCaughtUp(waiting.gl, () => clock.t);
    fence.start();
    clock.t = 200;
    expect(fence.poll()).toBeNull();
    waiting.state.lost = true;
    expect(fence.poll()).toBe('lost');

    const lost = gpu(clock, 0);
    lost.state.lost = true;
    const late = new GpuCaughtUp(lost.gl, () => clock.t);
    late.start();
    expect(late.poll()).toBe('lost');
    expect(lost.state.fences).toBe(0);
  });

  it('has nothing to wait for without fences', () => {
    const none = new GpuCaughtUp(null);
    none.start();
    expect(none.poll()).toBe('no-fence');
    const clock = { t: 0 };
    const { gl } = gpu(clock);
    const failed = new GpuCaughtUp({ ...gl, fenceSync: vi.fn(() => null) }, () => clock.t);
    failed.start();
    expect(failed.poll()).toBe('no-fence');
  });
});
