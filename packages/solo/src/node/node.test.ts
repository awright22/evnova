/**
 * The browser stand-ins for Node's modules give Node's answers.
 *
 * The server was written against Node. In the single-player build, the few
 * Node modules it imports are replaced with the files in this directory. This
 * runs each replacement beside the real module and compares them, so a
 * captain's token hashes the same and a recovery phrase unlocks the same
 * account whichever one did the work.
 */

import * as nodeCrypto from 'node:crypto';
import * as nodePath from 'node:path/posix';

import { describe, expect, it } from 'vitest';

import * as crypto from './crypto.ts';
import * as fs from './fs.ts';
import * as path from './path.ts';

describe('the stand-in for node:crypto', () => {
  it('hashes with SHA-256 as Node does, in every form the server asks for', () => {
    for (const text of ['', 'a device token', 'żółć and other non-ASCII text']) {
      expect(crypto.createHash('sha256').update(text, 'utf8').digest('hex')).toBe(
        nodeCrypto.createHash('sha256').update(text, 'utf8').digest('hex'),
      );
      expect([...crypto.createHash('sha256').update(text).digest()]).toEqual([
        ...nodeCrypto.createHash('sha256').update(text).digest(),
      ]);
    }

    // Fed in pieces, as a stream would feed it.
    expect(crypto.createHash('sha256').update('two ').update('pieces').digest('base64')).toBe(
      nodeCrypto.createHash('sha256').update('two pieces').digest('base64'),
    );
  });

  it('says so when asked for a hash it does not have', () => {
    expect(() => crypto.createHash('md5')).toThrow(/sha256 only/);
  });

  it('derives the same key from a phrase as Node does, at the work factor the server uses', () => {
    // The factor in the server's accounts module. A recovery phrase hashed by
    // one implementation has to be accepted by the other.
    const work = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
    const phrase = 'amber kestrel ledger';
    const salt = '9f1c2b3a4d5e6f708192a3b4c5d6e7f8';

    expect(crypto.scryptSync(phrase, salt, 32, work).toString('hex')).toBe(
      nodeCrypto.scryptSync(phrase, salt, 32, work).toString('hex'),
    );
  }, 30_000);

  it('refuses scrypt work that needs more memory than it is allowed, as Node does', () => {
    const tooMuch = { N: 32768, r: 8, p: 1, maxmem: 1024 * 1024 };
    expect(() => crypto.scryptSync('p', 's', 32, tooMuch)).toThrow(RangeError);
    expect(() => nodeCrypto.scryptSync('p', 's', 32, tooMuch)).toThrow(RangeError);
  });

  it('gives random bytes of the length asked for, as a buffer that prints as hex', () => {
    for (const size of [0, 16, 32, 70_000]) {
      expect(crypto.randomBytes(size)).toHaveLength(size);
    }
    expect(crypto.randomBytes(16).toString('hex')).toMatch(/^[0-9a-f]{32}$/);
    // Not the same bytes twice. Sixteen random bytes repeating is not a
    // chance worth allowing for.
    expect(crypto.randomBytes(16).toString('hex')).not.toBe(crypto.randomBytes(16).toString('hex'));
    // And not left as zeroes past the first block the generator fills.
    expect(crypto.randomBytes(70_000).subarray(65_536).some((byte) => byte !== 0)).toBe(true);
  });

  it('draws whole numbers inside the range, and reaches both ends of it', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) seen.add(crypto.randomInt(6));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5]);

    const shifted = new Set<number>();
    for (let i = 0; i < 2000; i++) shifted.add(crypto.randomInt(10, 13));
    expect([...shifted].sort()).toEqual([10, 11, 12]);
  });

  it('refuses a range it cannot draw from, as Node does', () => {
    expect(() => crypto.randomInt(0)).toThrow(RangeError);
    expect(() => nodeCrypto.randomInt(0)).toThrow(RangeError);
    expect(() => crypto.randomInt(5, 5)).toThrow(RangeError);
    expect(() => nodeCrypto.randomInt(5, 5)).toThrow(RangeError);
  });

  it('makes a version 4 UUID', () => {
    const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(crypto.randomUUID()).toMatch(v4);
    expect(crypto.randomUUID()).not.toBe(crypto.randomUUID());
  });

  it('compares bytes as Node does, including the refusal when the lengths differ', () => {
    const a = new TextEncoder().encode('the same');
    const b = new TextEncoder().encode('the same');
    const c = new TextEncoder().encode('the sane');
    expect(crypto.timingSafeEqual(a, b)).toBe(nodeCrypto.timingSafeEqual(a, b));
    expect(crypto.timingSafeEqual(a, c)).toBe(nodeCrypto.timingSafeEqual(a, c));
    expect(crypto.timingSafeEqual(a, b)).toBe(true);
    expect(crypto.timingSafeEqual(a, c)).toBe(false);

    const short = new TextEncoder().encode('short');
    expect(() => crypto.timingSafeEqual(a, short)).toThrow(RangeError);
    expect(() => nodeCrypto.timingSafeEqual(a, short)).toThrow(RangeError);
  });
});

describe('the stand-in for node:path', () => {
  const joins: string[][] = [
    ['data', 'snapshots'],
    ['./data', 'snapshots', 'marque.db'],
    ['data/', '/snapshots/'],
    ['a', '..', 'b'],
    ['..', 'a'],
    ['/a', '../..', 'b'],
    ['a/', '../'],
    ['', ''],
  ];
  it.each(joins)('joins %j as Node does', (...parts) => {
    expect(path.join(...parts)).toBe(nodePath.join(...parts));
  });

  // Node resolves against the working directory, and this stand-in's working
  // directory is the root, so the cases are the ones with an absolute part or
  // none at all compared from the root.
  const resolves: string[][] = [
    ['/data', 'snapshots'],
    ['/data', '/other', 'file'],
    ['/a/b', '..', 'c'],
    ['/a', '../../..', 'b'],
  ];
  it.each(resolves)('resolves %j as Node does', (...parts) => {
    expect(path.resolve(...parts)).toBe(nodePath.resolve(...parts));
  });

  it('resolves a bare name against the root, which is its working directory', () => {
    expect(path.resolve('.devmode.json')).toBe('/.devmode.json');
  });

  const names = ['/data/snapshots/marque.db', 'marque.db', '/marque.db', '/data/snapshots/', '/'];
  it.each(names)('takes %j apart as Node does', (name) => {
    expect(path.dirname(name)).toBe(nodePath.dirname(name));
    expect(path.basename(name)).toBe(nodePath.basename(name));
  });
});

describe('the stand-in for node:fs', () => {
  it('says truthfully that no file exists', () => {
    expect(fs.existsSync('/anything')).toBe(false);
  });

  it('fails out loud when asked to touch a file, and says why', () => {
    expect(() => fs.readdirSync()).toThrow(/no file system/);
    expect(() => fs.appendFileSync()).toThrow(/no file system/);
  });
});
