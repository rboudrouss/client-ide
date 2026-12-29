import { Transform } from '@jspm/core/nodelibs/stream';
import { Buffer } from './buffer.js';
import { codec, freeing } from './codec.js';

const TYPES = { md5: 3, ripemd160: 4, rmd160: 4, sha1: 5, sha224: 8, sha256: 9, sha384: 10, sha512: 11, 'sha3-224': 16, 'sha3-256': 17, 'sha3-384': 18, 'sha3-512': 19 };
const BLOCKS = { 10: 128, 11: 128, 16: 144, 17: 136, 18: 104, 19: 72 };
const NATIVE_ALIASES = /^(?:rsa-)?(?:(sha)-(?=\d))?/;
const [INNER, OUTER] = [0x36, 0x5c];
const hashes = freeing('hash_close');

const failure = (Type, code, message) => Object.assign(new Type(message), { code });
const typeOf = (name) => {
  const type = TYPES[String(name).toLowerCase().replace(NATIVE_ALIASES, '$1')];
  if (!type) throw new Error('Digest method not supported');
  return type;
};
export const bytesOf = (data, encoding) => {
  if (typeof data === 'string') return Buffer.from(data, encoding === 'buffer' ? undefined : encoding);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer || data instanceof SharedArrayBuffer) return new Uint8Array(data);
  throw failure(TypeError, 'ERR_INVALID_ARG_TYPE', 'The "data" argument must be of type string or an instance of Buffer, TypedArray, or DataView.');
};
const encodedAs = (bytes, encoding) => (encoding && encoding !== 'buffer' ? bytes.toString(encoding) : bytes);

class Digest extends Transform {
  #type;
  #handle;

  constructor(type, handle = codec().hash_open(type), options = undefined) {
    super(options);
    this.#type = type;
    this.#handle = handle;
    hashes.own(this, handle);
  }

  #opened() {
    if (!this.#handle) throw failure(Error, 'ERR_CRYPTO_HASH_FINALIZED', 'Digest already called');
    return this.#handle;
  }

  update(data, encoding) {
    const { capacity, give, hash_update: update } = codec();
    const handle = this.#opened();
    const bytes = bytesOf(data, encoding);
    for (let start = 0; start < bytes.length; start += capacity) {
      const part = bytes.subarray(start, start + capacity);
      give(part);
      update(handle, part.length);
    }
    return this;
  }

  digest(encoding) {
    const { hash_digest: finish, taken } = codec();
    const size = finish(this.#opened());
    hashes.disown(this);
    this.#handle = 0;
    return encodedAs(Buffer.from(taken(size)), encoding);
  }

  _copy(options) {
    return new this.constructor(this.#type, codec().hash_copy(this.#type, this.#opened()), options);
  }

  _transform(chunk, encoding, callback) {
    this.update(chunk, encoding);
    callback();
  }

  _flush(callback) {
    this.push(this.digest());
    callback();
  }
}

export class Hash extends Digest {
  copy(options) {
    return this._copy(options);
  }
}

export class Hmac extends Digest {
  #outer;

  constructor(type, key) {
    super(type);
    const block = new Uint8Array(BLOCKS[type] ?? 64);
    block.set(key.length > block.length ? new Hash(type).update(key).digest() : key);
    this.update(block.map((byte) => byte ^ INNER));
    this.#outer = new Hash(type).update(block.map((byte) => byte ^ OUTER));
  }

  digest(encoding) {
    return this.#outer.update(super.digest()).digest(encoding);
  }
}

export const isKnown = (name) => {
  try {
    return Boolean(typeOf(name));
  } catch {
    return false;
  }
};
export const createHash = (name, options) => new Hash(typeOf(name), undefined, options);
export const createHmac = (name, key) => new Hmac(typeOf(name), bytesOf(key));
export const getHashes = () => ['RSA-MD5', 'RSA-RIPEMD160', 'RSA-SHA1', 'RSA-SHA224', 'RSA-SHA256', 'RSA-SHA384', 'RSA-SHA512', ...Object.keys(TYPES)];

function derive(name, before, password, salt, parameters, size) {
  const { allocate, place, release, view, [name]: run } = codec();
  const [secret, seasoning] = [password, salt].map((data) => bytesOf(data));
  const [key, ...placed] = [allocate(size || 1), place(secret), place(seasoning)];
  const code = run(...before, placed[0], secret.length, placed[1], seasoning.length, ...parameters, key, size);
  const derived = Buffer.from(view(key, size));
  [key, ...placed].forEach(release);
  if (code) throw failure(Error, 'ERR_CRYPTO_OPERATION_FAILED', 'Key derivation failed');
  return derived;
}

export const pbkdf2Sync = (password, salt, iterations, size, name) => derive('pbkdf2', [typeOf(name)], password, salt, [iterations], size);

export function scryptSync(password, salt, size, options = {}) {
  const { N = options.cost ?? 16384, r = options.blockSize ?? 8, p = options.parallelization ?? 1, maxmem = 32 << 20 } = options;
  const isPowerOfTwo = N > 1 && Number.isInteger(Math.log2(N));
  if (!isPowerOfTwo || 128 * N * r > maxmem) throw failure(RangeError, 'ERR_CRYPTO_INVALID_SCRYPT_PARAMS', `Invalid scrypt params${isPowerOfTwo ? ': memory limit exceeded' : ''}`);
  return derive('scrypt', [], password, salt, [N, r, p], size);
}

export function hkdfSync(name, key, salt, info, size) {
  const secret = createHmac(name, bytesOf(salt)).update(key).digest();
  const parts = [];
  for (let length = 0; length < size; length += secret.length) {
    parts.push(createHmac(name, secret).update(parts.at(-1) ?? '').update(info).update(new Uint8Array([parts.length + 1])).digest());
  }
  return new Uint8Array(Buffer.concat(parts).subarray(0, size)).buffer;
}

export const later = (run) => (...args) => {
  const callback = args.pop();
  let key;
  try {
    key = run(...args);
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) throw error;
    queueMicrotask(() => callback(error));
    return;
  }
  queueMicrotask(() => callback(null, key));
};
