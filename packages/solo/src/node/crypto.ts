/**
 * `node:crypto`, for the server running in a browser.
 *
 * Only what the server and the Colyseus router call, with Node's behaviour for
 * each: the same digests, the same key from the same phrase, the same errors.
 * Random bytes come from the browser's generator. SHA-256 and scrypt come from
 * a library (`@noble/hashes`), because the browser's own are asynchronous and
 * the server calls them inside a synchronous transaction, and the browser has
 * no scrypt at all.
 *
 * `crypto.test.ts` runs every function here beside Node's and compares them.
 */

import { scrypt } from '@noble/hashes/scrypt.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { Buffer } from 'buffer';

/** The most bytes the browser's generator gives in one call. */
const RANDOM_QUOTA = 65_536;

export function randomBytes(size: number): Buffer {
  const bytes = Buffer.alloc(size);
  for (let at = 0; at < size; at += RANDOM_QUOTA) {
    crypto.getRandomValues(bytes.subarray(at, Math.min(size, at + RANDOM_QUOTA)));
  }
  return bytes;
}

/** A version 4 UUID. */
export function randomUUID(): string {
  // The browser's own is only there on a secure page (HTTPS or localhost).
  // The game has no other need of one, so it is built by hand elsewhere
  // instead of refusing to run when opened over plain HTTP on a local network.
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();

  const bytes = randomBytes(16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

/** The widest range `randomInt` draws from: one 32-bit draw per attempt. */
const WIDEST_RANGE = 2 ** 32;

/**
 * A whole number at random: `[0, max)` given one argument, `[min, max)` given two.
 *
 * Node allows a range up to 2^48. This allows 2^32, which is far more than
 * anything here asks for, and says so if asked for more.
 */
export function randomInt(minOrMax: number, max?: number): number {
  const low = max === undefined ? 0 : minOrMax;
  const high = max === undefined ? minOrMax : max;
  if (!Number.isSafeInteger(low) || !Number.isSafeInteger(high)) {
    throw new TypeError('randomInt takes safe integers');
  }
  const range = high - low;
  if (range <= 0 || range > WIDEST_RANGE) {
    throw new RangeError(`randomInt cannot draw from a range of ${range}`);
  }

  // Draws at or past the last whole multiple of the range are thrown back,
  // or the low end of the range would come up more often than the rest.
  const limit = Math.floor(WIDEST_RANGE / range) * range;
  const draw = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(draw);
    if (draw[0]! < limit) return low + (draw[0]! % range);
  }
}

type Encoding = 'hex' | 'base64' | 'utf8' | 'latin1';

export interface Hash {
  update(data: string | Uint8Array, encoding?: Encoding): Hash;
  digest(): Buffer;
  digest(encoding: Encoding): string;
}

/** SHA-256, fed in pieces. The only algorithm anything here asks for. */
export function createHash(algorithm: string): Hash {
  if (algorithm.toLowerCase() !== 'sha256') {
    throw new Error(`the single-player build hashes with sha256 only, not ${algorithm}`);
  }
  const state = sha256.create();
  const hash: Hash = {
    update(data, encoding = 'utf8') {
      state.update(typeof data === 'string' ? Buffer.from(data, encoding) : data);
      return hash;
    },
    digest: ((encoding?: Encoding) => {
      const out = Buffer.from(state.digest());
      return encoding === undefined ? out : out.toString(encoding);
    }) as Hash['digest'],
  };
  return hash;
}

export interface ScryptOptions {
  readonly N?: number;
  readonly cost?: number;
  readonly r?: number;
  readonly blockSize?: number;
  readonly p?: number;
  readonly parallelization?: number;
  readonly maxmem?: number;
}

/** Node's defaults, for a caller that leaves a factor out. */
const SCRYPT_DEFAULTS = { N: 16_384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 } as const;

/**
 * A key from a password, the slow way on purpose. Text is taken as UTF-8.
 *
 * In pure JavaScript this takes a few hundred milliseconds at the server's
 * work factor, and nothing else runs meanwhile. It is called when a captain
 * signs up or recovers an account, which is before they are in the world.
 */
export function scryptSync(
  password: string | Uint8Array,
  salt: string | Uint8Array,
  keyLength: number,
  options: ScryptOptions = {},
): Buffer {
  const N = options.N ?? options.cost ?? SCRYPT_DEFAULTS.N;
  const r = options.r ?? options.blockSize ?? SCRYPT_DEFAULTS.r;
  const p = options.p ?? options.parallelization ?? SCRYPT_DEFAULTS.p;
  const maxmem = options.maxmem ?? SCRYPT_DEFAULTS.maxmem;

  // Node refuses work that needs more than `maxmem`, by this measure.
  if (128 * N * r > maxmem) {
    throw new RangeError('scrypt: the work asked for needs more memory than maxmem allows');
  }

  return Buffer.from(scrypt(password, salt, { N, r, p, dkLen: keyLength, maxmem: maxmem + 128 * r * p + 1024 }));
}

/**
 * Whether two byte strings are equal, in time that does not depend on where
 * they first differ. Throws when the lengths differ, as Node's does.
 */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) {
    throw new RangeError('Input buffers must have the same byte length');
  }
  let difference = 0;
  for (let i = 0; i < a.byteLength; i++) difference |= a[i]! ^ b[i]!;
  return difference === 0;
}

export default { createHash, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual };
