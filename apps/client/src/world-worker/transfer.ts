/**
 * Packs plain data with typed arrays into one `ArrayBuffer`, so a worker can hand it to the main
 * thread by **transfer** (zero copy) instead of structured cloning (#161). The typed arrays'
 * bytes go into the buffer as they are, and `unpack` returns views on them (no copy). Everything
 * else (numbers, strings, plain objects and arrays) is written as JSON in the same buffer.
 *
 * Layout: `[u32 JSON byte length][JSON, UTF-8][padding to 8][typed-array bytes, each 8-aligned]`.
 * In the JSON a typed array is `{"$ta": kind, "o": byteOffset, "n": length}`, and a number JSON
 * cannot hold (NaN, ±Infinity, −0) is `{"$num": "NaN" | "Infinity" | "-Infinity" | "-0"}`.
 */

const KINDS = {
  Float32Array,
  Float64Array,
  Int8Array,
  Int16Array,
  Int32Array,
  Uint8Array,
  Uint8ClampedArray,
  Uint16Array,
  Uint32Array,
} as const;
type Kind = keyof typeof KINDS;
type AnyTypedArray = InstanceType<(typeof KINDS)[Kind]>;

const ALIGN = 8;
const HEADER = 4;
const align = (n: number) => Math.ceil(n / ALIGN) * ALIGN;

function kindOf(value: ArrayBufferView): Kind {
  const name = value.constructor.name;
  if (!(name in KINDS)) throw new Error(`transfer: unsupported typed array ${name}`);
  return name as Kind;
}

function specialNumber(value: number): string | null {
  if (Number.isNaN(value)) return 'NaN';
  if (value === Infinity) return 'Infinity';
  if (value === -Infinity) return '-Infinity';
  if (Object.is(value, -0)) return '-0';
  return null;
}

/** Pack `value` into one buffer; post it with `[buffer]` in the transfer list. */
export function pack(value: unknown): ArrayBuffer {
  const arrays: ArrayBufferView[] = [];
  let binaryLength = 0;
  const offsets: number[] = [];
  const json = JSON.stringify(value, function (this: unknown, key: string, v: unknown) {
    // JSON.stringify has already turned a typed array into a plain object by the time the
    // replacer sees `v`, so read the original from the holder.
    const raw = (this as Record<string, unknown>)[key];
    if (ArrayBuffer.isView(raw) && !(raw instanceof DataView)) {
      const offset = binaryLength;
      arrays.push(raw);
      offsets.push(offset);
      binaryLength = align(binaryLength + raw.byteLength);
      return { $ta: kindOf(raw), o: offset, n: (raw as AnyTypedArray).length };
    }
    if (typeof raw === 'number') {
      const special = specialNumber(raw);
      if (special) return { $num: special };
    }
    return v;
  });
  const text = new TextEncoder().encode(json);
  const binaryStart = align(HEADER + text.byteLength);
  const buffer = new ArrayBuffer(binaryStart + binaryLength);
  new DataView(buffer).setUint32(0, text.byteLength, true);
  new Uint8Array(buffer, HEADER, text.byteLength).set(text);
  const bytes = new Uint8Array(buffer, binaryStart);
  arrays.forEach((a, i) => {
    bytes.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), offsets[i]);
  });
  return buffer;
}

/** The value packed by `pack`; its typed arrays are views on `buffer` (no copy). */
export function unpack<T>(buffer: ArrayBuffer): T {
  const length = new DataView(buffer).getUint32(0, true);
  const json = new TextDecoder().decode(new Uint8Array(buffer, HEADER, length));
  const binaryStart = align(HEADER + length);
  return JSON.parse(json, (_key, v: unknown) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const o = v as { $ta?: Kind; o?: number; n?: number; $num?: string };
      if (o.$ta !== undefined && o.o !== undefined && o.n !== undefined) {
        const Ctor = KINDS[o.$ta];
        if (!Ctor) throw new Error(`transfer: unknown typed array ${o.$ta}`);
        return new Ctor(buffer, binaryStart + o.o, o.n);
      }
      if (o.$num !== undefined) return o.$num === '-0' ? -0 : Number(o.$num);
    }
    return v;
  }) as T;
}
