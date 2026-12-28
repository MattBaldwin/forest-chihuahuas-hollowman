/**
 * The upload counter (#412): calls and bytes per frame, the same helper on the benchmark's path
 * and in the forest's end-to-end walk.
 */
import { describe, expect, it } from 'vitest';
import { countUploads, summariseUploads } from '../src/engine/perf/upload-count';

class FakeGL {
  log: string[] = [];
  bufferData(..._a: unknown[]) {
    this.log.push('bufferData');
  }
  bufferSubData(..._a: unknown[]) {
    this.log.push('bufferSubData');
  }
  texImage2D(..._a: unknown[]) {
    this.log.push('texImage2D');
  }
  texSubImage2D(..._a: unknown[]) {
    this.log.push('texSubImage2D');
  }
  compressedTexSubImage2D(..._a: unknown[]) {
    this.log.push('compressedTexSubImage2D');
  }
  texImage3D(..._a: unknown[]) {
    this.log.push('texImage3D');
  }
  drawArrays(..._a: unknown[]) {
    this.log.push('drawArrays');
  }
}

describe('counting uploads (#412)', () => {
  it('counts calls and the bytes handed over, by kind of data, and passes every call on', () => {
    const gl = new FakeGL();
    const counter = countUploads(gl);
    gl.bufferData(1, new Float32Array(100), 2); // 400 bytes
    gl.bufferData(1, 4096, 2); // an allocation: a call, no data
    gl.bufferSubData(1, 0, new Uint16Array(50), 10, 20); // 20 elements of 2 bytes
    gl.bufferSubData(1, 0, new Uint8Array(64), 16); // from element 16: 48 bytes
    gl.texImage2D(1, 0, 2, 8, 8, 0, 3, 4, new Uint8Array(256)); // 256
    gl.texImage2D(1, 0, 2, 8, 8, 0, 3, 4, null); // an allocation
    gl.texSubImage2D(1, 0, 0, 0, 3, 4, { width: 10, height: 5 }); // an image: 10×5×4
    gl.texSubImage2D(1, 0, 0, 0, 8, 8, 3, 4, 1024); // from a pixel buffer: no data here
    gl.compressedTexSubImage2D(1, 0, 0, 0, 4, 4, 5, new Uint8Array(32)); // 32
    gl.texImage3D(1, 0, 2, 4, 4, 2, 0, 3, 4, new Uint8Array(128), 64); // from byte 64: 64
    gl.drawArrays(4, 0, 3); // not an upload
    expect(counter.take()).toEqual({ calls: 10, bytes: 400 + 40 + 48 + 256 + 200 + 32 + 64 });
    expect(gl.log).toHaveLength(11);
    // Taking starts again from 0.
    expect(counter.take()).toEqual({ calls: 0, bytes: 0 });
    counter.stop();
    gl.bufferData(1, new Float32Array(1), 2);
    expect(counter.take()).toEqual({ calls: 0, bytes: 0 });
    expect(Object.hasOwn(gl, 'bufferData')).toBe(false); // the prototype's method again
  });

  it('counts every context when given the prototype, and gives it back', () => {
    const before = FakeGL.prototype.texImage2D;
    const counter = countUploads(FakeGL.prototype);
    new FakeGL().texImage2D(1, 0, 2, 3, 4, { videoWidth: 2, videoHeight: 2, width: 0 });
    new FakeGL().texImage2D(1, 0, 2, 3, 4, { width: 1, height: 1 });
    expect(counter.take()).toEqual({ calls: 2, bytes: 16 + 4 });
    counter.stop();
    expect(FakeGL.prototype.texImage2D).toBe(before);
  });

  it('needs nothing from outside itself, so a page can be handed it as an init script', () => {
    // Rebuilt from its own text, with nothing else in scope.
    const rebuilt = new Function(`return (${countUploads.toString()})`)() as typeof countUploads;
    const gl = new FakeGL();
    const counter = rebuilt(gl);
    gl.bufferData(1, new Uint8Array(12), 2);
    expect(counter.take()).toEqual({ calls: 1, bytes: 12 });
  });

  it('sums a run: totals, the mean and the worst frame', () => {
    expect(
      summariseUploads([
        { calls: 2, bytes: 100 },
        { calls: 0, bytes: 0 },
        { calls: 7, bytes: 5000 },
      ]),
    ).toEqual({
      frames: 3,
      calls: { total: 9, mean: 3, worst: 7 },
      bytes: { total: 5100, mean: 1700, worst: 5000 },
    });
    expect(summariseUploads([]).calls.mean).toBe(0);
  });
});
