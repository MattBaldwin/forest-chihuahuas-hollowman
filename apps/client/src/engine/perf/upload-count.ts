/**
 * What is handed to the graphics card besides draws (#412): texture and buffer uploads, as calls
 * and bytes. A phone pays for every upload in the frame that makes it, so a frame that uploads a
 * lot is a hitch even when the scene is light.
 *
 * Counted, not timed: the same walk gives the same counts on a fast machine and a slow one.
 *
 * `countUploads` is self-contained (no outside names), so an end-to-end spec can hand it to the
 * page as an init script (`(${countUploads})(WebGL2RenderingContext.prototype)`) and the
 * benchmark can call it on its own context: one counter for both.
 */

/** Uploads since the last `take()`. */
export interface UploadTally {
  calls: number;
  bytes: number;
}

export interface UploadCounter {
  /** The calls and bytes since the last take, and start again from 0. */
  take(): UploadTally;
  /** Put the original methods back. */
  stop(): void;
}

/**
 * Counts the upload methods on `target`: a WebGL2 context, or `WebGL2RenderingContext.prototype`
 * to count every context of the page.
 *
 * Bytes are the data handed over: an array's own bytes (or the part of it named), an image,
 * canvas, bitmap or video at 4 bytes a pixel, and nothing for an upload from a bound pixel buffer
 * or an allocation without data (`texImage2D(..., null)`, `bufferData(target, size, usage)`),
 * which still count as calls.
 */
export function countUploads(target: object): UploadCounter {
  const methods = [
    'bufferData',
    'bufferSubData',
    'texImage2D',
    'texSubImage2D',
    'texImage3D',
    'texSubImage3D',
    'compressedTexImage2D',
    'compressedTexSubImage2D',
    'compressedTexImage3D',
    'compressedTexSubImage3D',
  ];
  type Fn = (...args: unknown[]) => unknown;
  const host = target as Record<string, Fn | undefined>;
  const own = new Map<string, { had: boolean; fn: Fn }>();
  let calls = 0;
  let bytes = 0;
  const isView = (v: unknown): v is ArrayBufferView & { BYTES_PER_ELEMENT?: number } =>
    ArrayBuffer.isView(v);
  /** An array's bytes, from element `from`, `count` elements if given. */
  const ofView = (v: ArrayBufferView & { BYTES_PER_ELEMENT?: number }, from = 0, count = 0) => {
    const each = v.BYTES_PER_ELEMENT ?? 1;
    return count > 0 ? count * each : Math.max(0, v.byteLength - from * each);
  };
  const ofSource = (v: unknown) => {
    if (!v || typeof v !== 'object') return 0;
    const s = v as { videoWidth?: number; videoHeight?: number; width?: number; height?: number };
    const w = s.videoWidth || s.width || 0;
    const h = s.videoHeight || s.height || 0;
    return w * h * 4;
  };
  const sizeOf = (name: string, a: unknown[]): number => {
    if (name === 'bufferData' || name === 'bufferSubData') {
      // bufferData(target, data, usage, from?, count?), bufferSubData(target, at, data, from?, count?)
      const data = name === 'bufferData' ? a[1] : a[2];
      if (!isView(data)) return data instanceof ArrayBuffer ? data.byteLength : 0;
      return ofView(data, Number(a[3] ?? 0), Number(a[4] ?? 0));
    }
    // Textures: the first array or image argument; a number where the data goes is an offset
    // into a bound pixel buffer, and null is an allocation.
    for (let i = a.length - 1; i >= 2; i--) {
      const v = a[i];
      if (isView(v)) {
        const from = typeof a[i + 1] === 'number' ? Number(a[i + 1]) : 0;
        return ofView(v, from);
      }
      if (v && typeof v === 'object') return ofSource(v);
    }
    return 0;
  };
  for (const name of methods) {
    const fn = host[name];
    if (typeof fn !== 'function') continue;
    own.set(name, { had: Object.prototype.hasOwnProperty.call(target, name), fn });
    host[name] = function (this: unknown, ...a: unknown[]) {
      calls++;
      bytes += sizeOf(name, a);
      return fn.apply(this, a);
    };
  }
  return {
    take() {
      const tally = { calls, bytes };
      calls = 0;
      bytes = 0;
      return tally;
    },
    stop() {
      for (const [name, { had, fn }] of own) {
        if (had) host[name] = fn;
        else delete host[name];
      }
      own.clear();
    },
  };
}

/** Uploads over a run, after what isn't counted. */
export interface UploadSummary {
  frames: number;
  calls: { total: number; mean: number; worst: number };
  bytes: { total: number; mean: number; worst: number };
}

/** Sum up per-frame tallies (pure). */
export function summariseUploads(frames: readonly UploadTally[]): UploadSummary {
  const n = frames.length;
  const sum = (k: keyof UploadTally) => frames.reduce((s, f) => s + f[k], 0);
  const worst = (k: keyof UploadTally) => frames.reduce((m, f) => Math.max(m, f[k]), 0);
  const calls = sum('calls');
  const bytes = sum('bytes');
  return {
    frames: n,
    calls: { total: calls, mean: n ? Math.round((calls / n) * 10) / 10 : 0, worst: worst('calls') },
    bytes: { total: bytes, mean: n ? Math.round(bytes / n) : 0, worst: worst('bytes') },
  };
}
