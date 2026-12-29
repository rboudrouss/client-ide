import { Transform } from '@jspm/core/nodelibs/stream';
import { Buffer } from '../buffer.js';
import { bytesOf } from '../hashes.js';
import { failure, sslFailure } from './errors.js';
import { closeCipher, nativeCipher, ownCipher, withMemory } from './native.js';

const TAG = 16;
const SIZES = [128, 192, 256];
const MODES = [
  { mode: 'ecb', native: 'ECB', nids: [418, 422, 426], ivLength: 0, isPadded: true },
  { mode: 'cbc', native: 'CBC', nids: [419, 423, 427], ivLength: 16, isPadded: true },
  { mode: 'ofb', native: 'OFB', nids: [420, 424, 428], ivLength: 16 },
  { mode: 'cfb', native: 'CFB128', nids: [421, 425, 429], ivLength: 16 },
  { mode: 'cfb', suffix: 'cfb8', native: 'CFB128', nids: [653, 654, 655], ivLength: 16, isByBytes: true },
  { mode: 'ctr', native: 'CTR', nids: [904, 905, 906], ivLength: 16 },
  { mode: 'gcm', native: 'GCM', nids: [895, 898, 901], ivLength: 12, isAuthenticated: true },
];
const CIPHERS = new Map([
  ...MODES.flatMap(({ suffix, native, nids, ...mode }) => SIZES.map((bits, i) => [`aes-${bits}-${suffix ?? mode.mode}`, { ...mode, native: `AES-${bits}-${native}`, nid: nids[i], keyLength: bits / 8, block: 16 }])),
  ['chacha20-poly1305', { mode: 'stream', native: 'CHACHA20-POLY1305', nid: 1018, keyLength: 32, ivLength: 12, block: 1, isAuthenticated: true }],
  ['des-ede3-cbc', { mode: 'cbc', native: 'DES-EDE3-CBC', nid: 44, keyLength: 24, ivLength: 8, block: 8, isPadded: true }],
]);
const ALIASES = { aes128: 'aes-128-cbc', aes192: 'aes-192-cbc', aes256: 'aes-256-cbc', des3: 'des-ede3-cbc', 'id-aes128-gcm': 'aes-128-gcm', 'id-aes192-gcm': 'aes-192-gcm', 'id-aes256-gcm': 'aes-256-gcm' };

const nameOf = (name) => ALIASES[name.toLowerCase()] ?? name.toLowerCase();
export const getCiphers = () => [...CIPHERS.keys(), ...Object.keys(ALIASES)].sort();

export function getCipherInfo(asked, { keyLength, ivLength } = {}) {
  const [name, info] = typeof asked === 'number' ? [...CIPHERS].find(([, { nid }]) => nid === asked) ?? [] : [nameOf(asked), CIPHERS.get(nameOf(asked))];
  if (!info || (keyLength !== undefined && keyLength !== info.keyLength)) return undefined;
  if (ivLength !== undefined && ivLength !== info.ivLength && !(info.mode === 'gcm' && ivLength > 0)) return undefined;
  return { mode: info.mode, name: info.mode === 'gcm' ? name.replace(/^aes-(\d+)-gcm$/, 'id-aes$1-gcm') : name, nid: info.nid, ...(info.mode !== 'stream' && { blockSize: info.isPadded ? info.block : 1 }), ...(info.ivLength && { ivLength: ivLength ?? info.ivLength }), keyLength: info.keyLength };
}

export class Cipher extends Transform {
  #handle;
  #info;
  #encrypts;
  #isPadded = true;
  #pending = Buffer.alloc(0);
  #authenticated = [];
  #hasStarted = false;
  #tagLength;
  #tag;

  constructor(name, key, vector, options, encrypts) {
    super(options);
    this.#info = CIPHERS.get(nameOf(name));
    this.#encrypts = encrypts;
    this.#tagLength = options?.authTagLength;
    if (!this.#info) throw failure(Error, 'ERR_CRYPTO_UNKNOWN_CIPHER', 'Unknown cipher');
    const { keyLength, ivLength, mode, native, isByBytes, isAuthenticated } = this.#info;
    const [secret, iv] = [bytesOf(key), vector === null ? new Uint8Array() : bytesOf(vector)];
    if (secret.length !== keyLength) throw failure(RangeError, 'ERR_CRYPTO_INVALID_KEYLEN', 'Invalid key length');
    if (iv.length !== ivLength && !(isAuthenticated && iv.length && mode === 'gcm')) throw failure(TypeError, 'ERR_CRYPTO_INVALID_IV', 'Invalid initialization vector');
    this.#handle = withMemory((functions, { place, placeAll }) => functions.cipher_open(place(new TextEncoder().encode(`${native}\0`)), placeAll(secret, iv), encrypts ? 1 : 0, isByBytes ? 1 : 0));
    if (!this.#handle) throw failure(Error, 'ERR_CRYPTO_OPERATION_FAILED', 'The cipher cannot be started');
    ownCipher(this, this.#handle);
  }

  #opened() {
    if (!this.#handle) throw failure(Error, 'ERR_CRYPTO_INVALID_STATE', 'Unsupported state');
    return this.#handle;
  }

  #start() {
    const handle = this.#opened();
    if (this.#hasStarted || !this.#info.isAuthenticated) return handle;
    this.#hasStarted = true;
    const data = Buffer.concat(this.#authenticated);
    withMemory((functions, { place }) => functions.cipher_authenticate(handle, place(data), data.length));
    return handle;
  }

  #transform(bytes) {
    const handle = this.#start();
    const { capacity, give, taken, cipher_update: update } = nativeCipher();
    const parts = [];
    for (let start = 0; start < bytes.length; start += capacity) {
      const part = bytes.subarray(start, start + capacity);
      give(part);
      if (update(handle, part.length)) throw failure(Error, 'ERR_CRYPTO_OPERATION_FAILED', 'Trying to add data in unsupported state');
      parts.push(taken(part.length));
    }
    return Buffer.concat(parts);
  }

  setAutoPadding(isPadded = true) {
    this.#isPadded = Boolean(isPadded);
    return this;
  }

  setAAD(data, options) {
    this.#authenticated.push(Buffer.from(bytesOf(data, options?.encoding)));
    return this;
  }

  getAuthTag() {
    if (!this.#encrypts || !this.#tag) throw failure(Error, 'ERR_CRYPTO_INVALID_STATE', 'Invalid state for operation getAuthTag');
    return Buffer.from(this.#tag);
  }

  setAuthTag(tag, encoding) {
    const bytes = Buffer.from(bytesOf(tag, encoding));
    const isAllowed = this.#info.mode === 'gcm' ? [4, 8, 12, 13, 14, 15, 16].includes(bytes.length) : bytes.length === TAG;
    if (!isAllowed || (this.#tagLength !== undefined && bytes.length !== this.#tagLength)) throw failure(TypeError, 'ERR_CRYPTO_INVALID_AUTH_TAG', `Invalid authentication tag length: ${bytes.length}`);
    this.#tag = bytes;
    return this;
  }

  update(data, inputEncoding, outputEncoding) {
    const given = bytesOf(data, inputEncoding);
    const { isPadded, block } = this.#info;
    let bytes = given;
    this.#opened();
    if (isPadded) {
      const all = Buffer.concat([this.#pending, given]);
      const isHeldBack = !this.#encrypts && this.#isPadded && all.length % block === 0;
      const ready = Math.max(0, Math.floor(all.length / block) - (isHeldBack ? 1 : 0)) * block;
      this.#pending = all.subarray(ready);
      bytes = all.subarray(0, ready);
    }
    const result = this.#transform(bytes);
    return outputEncoding && outputEncoding !== 'buffer' ? result.toString(outputEncoding) : result;
  }

  #lastBlock() {
    const { isPadded, block } = this.#info;
    if (!isPadded) return Buffer.alloc(0);
    const wrongLength = () => sslFailure('ERR_OSSL_WRONG_FINAL_BLOCK_LENGTH', '1C80006B', 'Provider routines', 'wrong final block length');
    if (!this.#isPadded) {
      if (this.#pending.length) throw wrongLength();
      return this.#pending;
    }
    const missing = block - this.#pending.length;
    if (this.#encrypts) return this.#transform(Buffer.concat([this.#pending, Buffer.alloc(missing, missing)]));
    if (missing) throw wrongLength();
    const last = this.#transform(this.#pending);
    const padding = last.at(-1);
    if (!padding || padding > block || !last.subarray(-padding).every((byte) => byte === padding)) throw sslFailure('ERR_OSSL_BAD_DECRYPT', '1C800064', 'Provider routines', 'bad decrypt');
    return last.subarray(0, block - padding);
  }

  #finishAuthenticated() {
    const handle = this.#start();
    const { give, taken, cipher_tag: tag, cipher_check: check } = nativeCipher();
    if (this.#encrypts) {
      tag(handle);
      this.#tag = Buffer.from(taken(this.#tagLength ?? TAG));
      return;
    }
    if (this.#tag) give(this.#tag);
    if (!this.#tag || check(handle, this.#tag.length)) throw new Error('Unsupported state or unable to authenticate data');
  }

  final(encoding) {
    const handle = this.#opened();
    try {
      const last = this.#lastBlock();
      if (this.#info.isAuthenticated) this.#finishAuthenticated();
      return encoding && encoding !== 'buffer' ? last.toString(encoding) : last;
    } finally {
      closeCipher(this, handle);
      this.#handle = 0;
    }
  }

  _transform(chunk, encoding, callback) {
    this.push(this.update(chunk, encoding));
    callback();
  }

  _flush(callback) {
    try {
      this.push(this.final());
      callback();
    } catch (error) {
      callback(error);
    }
  }
}

export function transformOnce(name, key, vector, data, encrypts) {
  const cipher = new Cipher(name, key, vector, undefined, encrypts);
  return Buffer.concat([cipher.update(data), cipher.final()]);
}
