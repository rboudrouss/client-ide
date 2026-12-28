import { sha256 } from '@noble/hashes/sha2.js';

const ALIGNMENT = 8;
const BUFFER = 1 << 20;
const LETTERS = '0123456789abcdfghijklmnpqrsvwxyz';
const PATH_HASH = 20;

const encoder = new TextEncoder();
const byBytes = ([a], [b]) => (a < b ? -1 : 1);

class ArchiveHash {
  #hash = sha256.create();
  #buffer = new Uint8Array(BUFFER);
  #filled = 0;
  size = 0;

  #reserve(length) {
    if (this.#filled + length > BUFFER) this.#flush();
    const start = this.#filled;
    this.#filled += length;
    this.size += length;
    return this.#buffer.subarray(start, start + length);
  }

  #flush() {
    this.#hash.update(this.#buffer.subarray(0, this.#filled));
    this.#filled = 0;
  }

  #length(length) {
    const field = this.#reserve(ALIGNMENT).fill(0);
    new DataView(field.buffer, field.byteOffset).setBigUint64(0, BigInt(length), true);
  }

  #pad(length) {
    this.#reserve(-length & ALIGNMENT - 1).fill(0);
  }

  strings(...texts) {
    for (const text of texts) {
      const bytes = encoder.encode(text);
      this.#length(bytes.length);
      this.#reserve(bytes.length).set(bytes);
      this.#pad(bytes.length);
    }
  }

  content(length, readInto) {
    this.#length(length);
    for (let done = 0; done < length;) {
      const part = this.#reserve(Math.min(BUFFER, length - done));
      readInto(part, done);
      done += part.length;
    }
    this.#pad(length);
  }

  digest() {
    this.#flush();
    return this.#hash.digest();
  }
}

export function hashArchive(handle, root) {
  const hash = new ArchiveHash();
  const add = (entry) => {
    hash.strings('(', 'type');
    if (entry.type === 'symlink') hash.strings('symlink', 'target', entry.target);
    else if (entry.type === 'file') {
      hash.strings('regular', ...(entry.isExecutable ? ['executable', ''] : []), 'contents');
      hash.content(entry.size, (part, offset) => handle.read(part, { at: entry.content + offset }));
    } else {
      hash.strings('directory');
      for (const [name, child] of [...entry.children].sort(byBytes)) {
        hash.strings('entry', '(', 'name', name, 'node');
        add(child);
        hash.strings(')');
      }
    }
    hash.strings(')');
  };
  hash.strings('nix-archive-1');
  add(root);
  return { size: hash.size, digest: hash.digest() };
}

function base32(bytes) {
  let text = '';
  for (let position = Math.ceil(bytes.length * 8 / 5) - 1; position >= 0; position--) {
    const bit = position * 5;
    const [index, shift] = [bit >> 3, bit & 7];
    text += LETTERS[(bytes[index] >> shift | (bytes[index + 1] ?? 0) << 8 - shift) & 31];
  }
  return text;
}

export function sourceName(digest) {
  const full = sha256(encoder.encode(`source:sha256:${digest.toHex()}:/nix/store:source`));
  const short = new Uint8Array(PATH_HASH);
  full.forEach((byte, index) => { short[index % PATH_HASH] ^= byte; });
  return `${base32(short)}-source`;
}
