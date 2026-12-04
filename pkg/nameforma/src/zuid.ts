import { randomBytes } from 'crypto';
import { OPB63_64 } from './opb63_64.js';

/**
 * Branded type for ZUID string values (22 OPB63_64 characters).
 */
export type ZUIDString = string & { readonly __brand: 'ZUIDString' };

const BLOCK_CHARS = OPB63_64.WIDTH; // 11
const VERSION_BINARY = 7n;
const VERSION_TEXT = 15n;
/** Version nibble occupies bits 48-51 counted from the MSB, i.e. value bits 12-15. */
const VERSION_SHIFT = 12n;
const VERSION_MASK = 0xfn << VERSION_SHIFT;
const SEQUENCE_MASK = 0xfffn;
const SEQUENCE_LIMIT = 0xfff; // largest 12-bit sequence
/** Base-63 digit alphabet, identical to OPB63_64 (code-point order). */
const ALPHABET =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
const MAX_HI = (1n << 64n) - 1n;
const SIGNATURE_MASK = (1n << 62n) - 1n;

/** Last millisecond and sequence issued by the shared generator. */
let lastMillis = -1;
let lastSequence = 0;

/**
 * Next (millis, sequence) for the shared generator (RFC 9562 section 6.2,
 * counter method). Values never decrease, even if the clock goes backward.
 *
 * @param nowMs current time in ms
 * @returns the next time and 12-bit sequence to issue
 */
function nextMillisAndSequence(nowMs: number): {
  millis: number;
  sequence: number;
} {
  if (nowMs > lastMillis) {
    lastMillis = nowMs;
    lastSequence = 0;
  } else if (lastSequence < SEQUENCE_LIMIT) {
    lastSequence += 1;
  } else {
    lastMillis += 1;
    lastSequence = 0;
  }
  return { millis: lastMillis, sequence: lastSequence };
}

/**
 * Advance the shared generator past a pinned (millis, sequence) so later
 * generated IDs sort after it. Never moves the generator backward.
 *
 * @param millis time of an ID created outside the generator
 * @param sequence 12-bit sequence of that ID
 */
function observeIssued(millis: number, sequence: number): void {
  if (
    millis > lastMillis ||
    (millis === lastMillis && sequence > lastSequence)
  ) {
    lastMillis = millis;
    lastSequence = sequence;
  }
}

/**
 * Build a 16-byte UUIDv7 buffer from its fields.
 *
 * @param millis Unix time in ms (48 bits)
 * @param sequence 12-bit sequence
 * @param signature 62-bit signature (variant bits are added)
 * @returns 16-byte UUIDv7 buffer
 */
function buildBuffer(
  millis: number,
  sequence: number,
  signature: bigint,
): Buffer {
  const buf = Buffer.alloc(16);
  buf.writeUIntBE(millis, 0, 6);
  buf[6] = 0x70 | ((sequence >> 8) & 0x0f);
  buf[7] = sequence & 0xff;
  buf.writeBigUInt64BE((signature & SIGNATURE_MASK) | (2n << 62n), 8);
  return buf;
}

/**
 * Buffer for the next generated ZUID, from the shared generator.
 *
 * @param signature 62-bit signature (random if omitted)
 * @returns 16-byte UUIDv7 buffer
 */
function generatedBuffer(signature?: bigint): Buffer {
  const { millis, sequence } = nextMillisAndSequence(Date.now());
  const sig =
    signature ?? randomBytes(8).readBigUInt64BE() & SIGNATURE_MASK;
  return buildBuffer(millis, sequence, sig);
}

/**
 * ZUID: a UUIDv7 with a base-63 text form.
 *
 * Specification:
 * - Binary: a standard 16-byte UUIDv7 (version 7 in byte 6, variant `10` in
 *   byte 8). Converting to and from UUIDv7 copies the buffer unchanged.
 * - Text: two 11-character OPB63_64 blocks, hi (bytes 0-7) then lo (bytes 8-15),
 *   for 22 characters with no hyphens. The version nibble is 15 in text only.
 * - Time block (hi): 48-bit Unix ms, 4-bit version, 12-bit sequence.
 *   The version sits below the timestamp, so it never changes a prefix's
 *   time window. This is why {@link ZUID.timeRangeOf} is within 1 ms of the
 *   exact bounds.
 * - Signature (lo): 62 free bits; the top 2 bits are the pinned variant `10`.
 *
 * @example
 * const z = ZUID.create();
 * ZUID.fromString(z.toString()).equals(z); // true
 */
export class ZUID {
  readonly #buf: Buffer;

  /**
   * With no argument, generates the next ID from the shared monotonic
   * generator, so successive `new ZUID()` calls are strictly increasing.
   *
   * @param buf optional 16-byte UUIDv7 buffer (copied); omit to generate
   * @throws Error if the buffer is not a valid UUIDv7
   */
  constructor(buf?: Buffer) {
    if (buf === undefined) {
      this.#buf = generatedBuffer();
      return;
    }
    if (!Buffer.isBuffer(buf) || buf.length !== 16) {
      throw new Error('ZUID requires a 16-byte buffer');
    }
    if (buf[6] >> 4 !== 7 || buf[8] >> 6 !== 2) {
      throw new Error('ZUID buffer is not UUIDv7 (version 7, variant 10)');
    }
    this.#buf = Buffer.from(buf);
  }

  /**
   * Create a ZUID with explicit control over its fields. Use `new ZUID()` for a
   * new ID; `create` is for special cases only, such as pinning a time,
   * sequence, or signature (e.g. tests and fixtures).
   *
   * With no `millis` or `sequence`, this is the same as `new ZUID()`: the ID
   * comes from the shared monotonic generator. Otherwise the given fields are
   * used exactly, which is not monotonic.
   *
   * @param millis Unix time in milliseconds (48 bits); omit to generate
   * @param sequence 12-bit sequence (random if omitted)
   * @param signature 62-bit signature (random if omitted)
   */
  static create(
    millis?: number,
    sequence?: number,
    signature?: bigint,
  ): ZUID {
    if (millis === undefined && sequence === undefined) {
      return new ZUID(generatedBuffer(signature));
    }
    const rnd = randomBytes(16);
    const seq = sequence ?? rnd.readUInt16BE(6) & 0xfff;
    const sig = signature ?? rnd.readBigUInt64BE(8) & SIGNATURE_MASK;
    return new ZUID(buildBuffer(millis ?? Date.now(), seq, sig));
  }

  /**
   * Parse a 22-character ZUID string. The text version (15) is mapped to 7.
   *
   * @throws RangeError if the length or version is wrong
   * @throws Error if a character is outside the alphabet
   */
  static fromString(text: string): ZUID {
    if (typeof text !== 'string' || text.length !== 2 * BLOCK_CHARS) {
      throw new RangeError(
        `ZUID must be ${2 * BLOCK_CHARS} characters: ${text}`,
      );
    }
    let hi = OPB63_64.decode(text.slice(0, BLOCK_CHARS));
    const lo = OPB63_64.decode(text.slice(BLOCK_CHARS));
    if ((hi & VERSION_MASK) >> VERSION_SHIFT !== VERSION_TEXT) {
      throw new RangeError(`ZUID text version must be 15: ${text}`);
    }
    hi = (hi & ~VERSION_MASK) | (VERSION_BINARY << VERSION_SHIFT);
    const buf = Buffer.alloc(16);
    buf.writeBigUInt64BE(hi, 0);
    buf.writeBigUInt64BE(lo, 8);
    return new ZUID(buf);
  }

  /** Copy of the 16-byte UUIDv7 buffer. */
  toBuffer(): Buffer {
    return Buffer.from(this.#buf);
  }

  /** The same 16 bytes as a UUIDv7 buffer (no conversion needed). */
  toUUIDv7(): Buffer {
    return this.toBuffer();
  }

  /**
   * Text form: 22 characters, with the version nibble set to 15.
   */
  toString(): ZUIDString {
    const hi = this.#buf.readBigUInt64BE(0);
    const lo = this.#buf.readBigUInt64BE(8);
    const textHi = (hi & ~VERSION_MASK) | (VERSION_TEXT << VERSION_SHIFT);
    return (OPB63_64.encode(textHi) + OPB63_64.encode(lo)) as ZUIDString;
  }

  /** First 11 characters of the text form: the time block. */
  timeId(): string {
    return this.toString().slice(0, BLOCK_CHARS);
  }

  /** Unix time in milliseconds. */
  get timestamp(): number {
    return Number(this.#buf.readBigUInt64BE(0) >> 16n);
  }

  /** 12-bit sequence counter. */
  get sequence(): number {
    return Number(this.#buf.readBigUInt64BE(0) & SEQUENCE_MASK);
  }

  /** 62-bit signature (variant bits excluded). */
  get signature(): bigint {
    return this.#buf.readBigUInt64BE(8) & SIGNATURE_MASK;
  }

  /** @returns -1, 0, or 1 by time, then sequence, then signature. */
  compare(other: ZUID): number {
    return Buffer.compare(this.#buf, other.#buf);
  }

  /** @returns true if both IDs have the same 16 bytes. */
  equals(other: ZUID): boolean {
    return this.compare(other) === 0;
  }

  /**
   * Create a ZUID at the current time carrying the given signature.
   *
   * @param signature 62-bit signature (variant bits are added automatically)
   */
  static forSignature(signature: bigint): ZUID {
    return ZUID.create(Date.now(), undefined, signature);
  }

  /**
   * Time window covered by a text prefix, rounded outward to whole milliseconds.
   *
   * Every ZUID whose text starts with `prefix` has a timestamp in
   * `[start, end)`. The window can be wider than the exact bounds by up to
   * 1 ms at each end, because the version nibble sits below the timestamp.
   * Approximate widths: 6 characters ≈ 15 s, 7 ≈ 240 ms, 8 ≈ 3.8 ms.
   *
   * @param prefix 1 to 11 characters of the time block
   * @returns `{ start, end }` in Unix ms, `start` inclusive, `end` exclusive
   * @throws RangeError if the prefix length is wrong or the prefix cannot
   *   name any 64-bit value
   * @throws Error if a character is outside the alphabet
   */
  static timeRangeOf(prefix: string): { start: number; end: number } {
    if (
      typeof prefix !== 'string' ||
      prefix.length < 1 ||
      prefix.length > BLOCK_CHARS
    ) {
      throw new RangeError(
        `ZUID time prefix must be 1-${BLOCK_CHARS} characters: ${prefix}`,
      );
    }
    let p = 0n;
    for (const c of prefix) {
      const digit = ALPHABET.indexOf(c);
      if (digit < 0) {
        throw new Error(`Invalid ZUID character: '${c}'`);
      }
      p = p * 63n + BigInt(digit);
    }
    const scale = 63n ** BigInt(BLOCK_CHARS - prefix.length);
    const lo = p * scale;
    if (lo > MAX_HI) {
      throw new RangeError(`ZUID time prefix exceeds 64 bits: ${prefix}`);
    }
    const hi = lo + scale - 1n > MAX_HI ? MAX_HI : lo + scale - 1n;
    return {
      start: Number(lo >> 16n),
      end: Number(hi >> 16n) + 1,
    };
  }

  /**
   * Create a ZUID that sorts strictly after this one, keeping its signature.
   *
   * - Time is the later of `msSys` and this ID's time.
   * - Same millisecond: sequence + 1.
   * - Sequence full (4095): time + 1 ms, sequence 0.
   *
   * Use with care. This is not general-purpose ID creation; prefer `new ZUID()`.
   * - It pins an ID to a chosen time outside the shared generator. The result
   *   is recorded in the generator, so later `new ZUID()` calls sort after it,
   *   but a future `msSys` moves the generator ahead of wall-clock time until
   *   real time catches up.
   * - A past `msSys` is not clamped to the generator's last issued value. The
   *   result can sort before IDs already issued by `new ZUID()`.
   * - Two calls on the same ID with the same `msSys` return equal (time, sequence)
   *   pairs with the same signature. Callers must not assume uniqueness from
   *   `after()` alone.
   *
   * @param msSys system time in ms (default: now)
   */
  after(msSys: number = Date.now()): ZUID {
    const ts = this.timestamp;
    let next: ZUID;
    if (msSys > ts) {
      next = ZUID.create(msSys, 0, this.signature);
    } else if (this.sequence < SEQUENCE_LIMIT) {
      next = ZUID.create(ts, this.sequence + 1, this.signature);
    } else {
      next = ZUID.create(ts + 1, 0, this.signature);
    }
    observeIssued(next.timestamp, next.sequence);
    return next;
  }
}
