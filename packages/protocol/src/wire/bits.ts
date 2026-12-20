/**
 * Bit-level writer and reader for the binary snapshot (ADR 0027). Values are written most
 * significant bit first. Small numbers use a prefix code (`writeVarUint`) so a zero costs one bit
 * and the common small deltas a handful.
 *
 * Only integer arithmetic on plain numbers: the encoder (server or sim worker) and the decoder
 * (any browser) must agree bit for bit.
 */

/**
 * Prefix-code buckets for `writeVarUint`: a run of `1` bits picks the bucket (ended by a `0`,
 * except after the last), then the value in that many bits. 0 is a lone `0` bit.
 */
const BUCKET_BITS = [4, 8, 12, 16, 32] as const;
const BUCKET_LIMIT = BUCKET_BITS.map((b) => 2 ** b);

/** The largest value `writeVarUint` accepts. */
export const MAX_VAR_UINT = 2 ** 32 - 1;

/** Number of bits needed for a positive integer (1 → 1, 2..3 → 2, 4..7 → 3, …). */
export function bitLength(x: number): number {
  let n = 0;
  while (x >= 1) {
    x = Math.floor(x / 2);
    n++;
  }
  return n;
}

/** Bits `writeExpGolomb(value, order)` takes. */
export function expGolombLength(value: number, order: number): number {
  return 2 * bitLength(Math.floor(value / 2 ** order) + 1) - 1 + order;
}

/** Signed to unsigned: 0, -1, 1, -2, 2, … → 0, 1, 2, 3, 4, … */
export function zigzag(n: number): number {
  return n >= 0 ? n * 2 : -n * 2 - 1;
}

export function unzigzag(u: number): number {
  return u % 2 === 0 ? u / 2 : -(u + 1) / 2;
}

export class BitWriter {
  private bytes: Uint8Array;
  private byte = 0;
  private bit = 0;

  constructor(capacity = 256) {
    this.bytes = new Uint8Array(capacity);
  }

  /** Write the low `count` bits of `value` (0 ≤ count ≤ 32, value an unsigned integer). */
  writeBits(value: number, count: number): void {
    for (let i = count - 1; i >= 0; i--) {
      // Bit i of value, without 32-bit operators (which would sign-wrap bit 31).
      const set = Math.floor(value / 2 ** i) % 2;
      if (this.byte >= this.bytes.length) this.grow();
      if (set) this.bytes[this.byte] = (this.bytes[this.byte] as number) | (0x80 >> this.bit);
      if (++this.bit === 8) {
        this.bit = 0;
        this.byte++;
      }
    }
  }

  writeBool(value: boolean): void {
    this.writeBits(value ? 1 : 0, 1);
  }

  /** An unsigned integer in the prefix code (see `BUCKET_BITS`). */
  writeVarUint(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > MAX_VAR_UINT) {
      throw new RangeError(`writeVarUint: ${value} is not a uint32`);
    }
    if (value === 0) {
      this.writeBits(0, 1);
      return;
    }
    this.writeBits(1, 1);
    for (let b = 0; b < BUCKET_BITS.length; b++) {
      const last = b === BUCKET_BITS.length - 1;
      if (last || value < (BUCKET_LIMIT[b] as number)) {
        if (!last) this.writeBits(0, 1);
        this.writeBits(value, BUCKET_BITS[b] as number);
        return;
      }
      this.writeBits(1, 1);
    }
  }

  writeVarInt(value: number): void {
    this.writeVarUint(zigzag(value));
  }

  /**
   * An unsigned integer in the Exp-Golomb code of order `order`: the quotient by 2^order as
   * order-0 Exp-Golomb (n zeros, then quotient + 1 in n + 1 bits), then the remainder in `order`
   * bits. Small orders suit values near 0; larger ones suit values around 2^order.
   */
  writeExpGolomb(value: number, order: number): void {
    const unit = 2 ** order;
    const q = Math.floor(value / unit);
    const x = q + 1;
    const n = bitLength(x) - 1;
    this.writeBits(0, n);
    this.writeBits(x, n + 1);
    this.writeBits(value - q * unit, order);
  }

  /** A short string: its length, then each UTF-16 code unit. */
  writeString(value: string): void {
    this.writeVarUint(value.length);
    for (let i = 0; i < value.length; i++) this.writeVarUint(value.charCodeAt(i));
  }

  /** The bytes written so far, in a buffer of their own (safe to transfer). */
  finish(): Uint8Array {
    return this.bytes.slice(0, this.byte + (this.bit > 0 ? 1 : 0));
  }

  private grow(): void {
    const next = new Uint8Array(this.bytes.length * 2);
    next.set(this.bytes);
    this.bytes = next;
  }
}

/** Thrown when a message ends early or holds a value out of range. */
export class WireFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WireFormatError';
  }
}

/** A snapshot from another protocol version: nothing after it can be decoded either. */
export class WireVersionError extends WireFormatError {
  constructor(message: string) {
    super(message);
    this.name = 'WireVersionError';
  }
}

export class BitReader {
  private readonly bytes: Uint8Array;
  private byte = 0;
  private bit = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  readBits(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) {
      if (this.byte >= this.bytes.length) throw new WireFormatError('Message ended early');
      const set = ((this.bytes[this.byte] as number) >> (7 - this.bit)) & 1;
      value = value * 2 + set;
      if (++this.bit === 8) {
        this.bit = 0;
        this.byte++;
      }
    }
    return value;
  }

  readBool(): boolean {
    return this.readBits(1) === 1;
  }

  readVarUint(): number {
    if (this.readBits(1) === 0) return 0;
    for (let b = 0; b < BUCKET_BITS.length; b++) {
      const last = b === BUCKET_BITS.length - 1;
      if (last || this.readBits(1) === 0) return this.readBits(BUCKET_BITS[b] as number);
    }
    /* c8 ignore next */
    throw new WireFormatError('Unreachable');
  }

  readVarInt(): number {
    return unzigzag(this.readVarUint());
  }

  readExpGolomb(order: number): number {
    let n = 0;
    while (this.readBits(1) === 0) {
      if (++n > 40) throw new WireFormatError('Exp-Golomb prefix too long');
    }
    // The leading 1 was the top bit of x = quotient + 1.
    const x = 2 ** n + this.readBits(n);
    return (x - 1) * 2 ** order + this.readBits(order);
  }

  readString(maxLength = 256): string {
    const length = this.readVarUint();
    if (length > maxLength) throw new WireFormatError(`String of ${length} is too long`);
    let out = '';
    for (let i = 0; i < length; i++) out += String.fromCharCode(this.readVarUint() & 0xffff);
    return out;
  }
}
