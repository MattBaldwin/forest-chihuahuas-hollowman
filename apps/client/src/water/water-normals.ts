/**
 * A tileable ripple normal map for the water (#242), made on the client: a sum of plane waves
 * whose wave numbers are whole multiples of the tile, so it repeats seamlessly. RGB is the normal
 * (tangent space, +Z up), A is the height (0..1), which the shader uses as noise for the shoreline.
 * Deterministic (a fixed LCG), so captures repeat.
 */
export const WATER_NORMAL_SIZE = 256;

interface Wave {
  kx: number;
  ky: number;
  amp: number;
  phase: number;
}

function waves(): Wave[] {
  let seed = 0x2f6b1d3;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const out: Wave[] = [];
  // Ripples of every direction, from a few long swells to many short wavelets (amplitude ∝ 1/k).
  for (let i = 0; i < 28; i++) {
    const k = 2 + Math.floor(rnd() * rnd() * 22);
    const angle = rnd() * Math.PI * 2;
    const kx = Math.round(Math.cos(angle) * k);
    const ky = Math.round(Math.sin(angle) * k);
    if (kx === 0 && ky === 0) continue;
    out.push({ kx, ky, amp: 1 / Math.hypot(kx, ky) ** 1.15, phase: rnd() * Math.PI * 2 });
  }
  return out;
}

/** RGBA8 pixels, `size`² (rows along +Y). */
export function waterNormalPixels(size = WATER_NORMAL_SIZE): Uint8Array {
  const ws = waves();
  const n = size * size;
  const h = new Float32Array(n);
  const dx = new Float32Array(n);
  const dy = new Float32Array(n);
  const tau = Math.PI * 2;
  // cos(a + b) = cos a cos b − sin a sin b: per-wave row and column tables, so the inner loop is
  // multiply-adds only.
  const cx = new Float32Array(size);
  const sx = new Float32Array(size);
  const cy = new Float32Array(size);
  const sy = new Float32Array(size);
  for (const w of ws) {
    for (let i = 0; i < size; i++) {
      const ax = (tau * w.kx * i) / size + w.phase;
      cx[i] = Math.cos(ax);
      sx[i] = Math.sin(ax);
      const ay = (tau * w.ky * i) / size;
      cy[i] = Math.cos(ay);
      sy[i] = Math.sin(ay);
    }
    // Slopes per tile (the shader scales them): d/dx sin(θ) = k cos(θ).
    const gx = w.amp * tau * w.kx;
    const gy = w.amp * tau * w.ky;
    for (let y = 0; y < size; y++) {
      const c2 = cy[y]!;
      const s2 = sy[y]!;
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const c = cx[x]! * c2 - sx[x]! * s2;
        const s = sx[x]! * c2 + cx[x]! * s2;
        h[row + x] = h[row + x]! + w.amp * s;
        dx[row + x] = dx[row + x]! + gx * c;
        dy[row + x] = dy[row + x]! + gy * c;
      }
    }
  }
  let hMin = Infinity;
  let hMax = -Infinity;
  let gMax = 0;
  for (let i = 0; i < n; i++) {
    hMin = Math.min(hMin, h[i]!);
    hMax = Math.max(hMax, h[i]!);
    gMax = Math.max(gMax, Math.abs(dx[i]!), Math.abs(dy[i]!));
  }
  // Normalised so the steepest slope is about 1 (45°); the shader sets the real strength.
  const g = 1 / gMax;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const nx = -dx[i]! * g;
    const ny = -dy[i]! * g;
    const len = Math.hypot(nx, ny, 1);
    out[i * 4] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
    out[i * 4 + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
    out[i * 4 + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
    out[i * 4 + 3] = Math.round(((h[i]! - hMin) / (hMax - hMin)) * 255);
  }
  return out;
}
