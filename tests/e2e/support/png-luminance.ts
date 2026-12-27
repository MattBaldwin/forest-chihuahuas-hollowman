import { inflateSync } from 'node:zlib';

/**
 * The brightness of a PNG (#353): the mean and the spread (standard deviation) of its luminance,
 * 0–255. A blank or black frame has almost no spread or no light. Decodes the 8-bit, non-interlaced
 * RGB or RGBA PNGs Chrome's screencast sends, with Node's zlib: no image library needed.
 */
export function pngLuminance(png: Buffer): { mean: number; spread: number } {
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const data: Buffer[] = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8];
      const colour = body[9];
      const interlace = body[12];
      if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace !== 0) {
        throw new Error(
          `unsupported PNG: depth ${depth}, colour ${colour}, interlace ${interlace}`,
        );
      }
      channels = colour === 6 ? 4 : 3;
    } else if (type === 'IDAT') {
      data.push(body);
    } else if (type === 'IEND') {
      break;
    }
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const row = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  let sum = 0;
  let squares = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? row[x - channels]! : 0;
      const up = prev[x]!;
      const corner = x >= channels ? prev[x - channels]! : 0;
      let value = line[x]!;
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) value += paeth(left, up, corner);
      row[x] = value & 0xff;
    }
    for (let x = 0; x < stride; x += channels) {
      const l = 0.2126 * row[x]! + 0.7152 * row[x + 1]! + 0.0722 * row[x + 2]!;
      sum += l;
      squares += l * l;
    }
    prev.set(row);
  }
  const count = width * height;
  const mean = sum / count;
  return { mean, spread: Math.sqrt(Math.max(0, squares / count - mean * mean)) };
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
