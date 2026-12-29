import { Buffer } from '../buffer.js';
import { bytesOf } from '../hashes.js';
import { curveNamed } from './curves.js';
import { padded, withoutZeros } from './der.js';
import { failure } from './errors.js';
import { privateMaterial, publicMaterial } from './keys.js';
import { curvePoint, generatePrimeBytes, generateScalar, MONTGOMERY, power } from './primitives.js';

const GROUPS = { modp1: [768, 149686n], modp2: [1024, 129093n], modp5: [1536, 741804n], modp14: [2048, 124476n], modp15: [3072, 1690314n], modp16: [4096, 240904n], modp17: [6144, 929484n], modp18: [8192, 4743158n] };
const GUARD = 64n;

const bytesOfNumber = (number) => Buffer.from(number.toString(16).padStart(2 * Math.ceil(number.toString(16).length / 2), '0'), 'hex');
const encoded = (bytes, encoding) => (encoding && encoding !== 'buffer' ? bytes.toString(encoding) : bytes);
const given = (value, encoding) => Buffer.from(bytesOf(value, encoding));

function arccotangent(x, unity) {
  let [term, sum] = [unity / x, unity / x];
  for (let n = 3n, sign = -1n; term; n += 2n, sign = -sign) {
    term /= x * x;
    sum += (sign * term) / n;
  }
  return sum;
}

function primeOf(group) {
  const [bits, offset] = GROUPS[group];
  const precision = BigInt(bits - 130);
  const unity = 1n << (precision + GUARD);
  const pi = (4n * (4n * arccotangent(5n, unity) - arccotangent(239n, unity))) >> GUARD;
  const size = BigInt(bits);
  return bytesOfNumber((1n << size) - (1n << (size - 64n)) - 1n + ((pi + offset) << 64n));
}

export class DiffieHellman {
  #prime;
  #generator;
  #private;
  #public;

  constructor(prime, generator) {
    this.#prime = prime;
    this.#generator = generator;
    this.verifyError = 0;
  }

  generateKeys(encoding) {
    this.#private ??= withoutZeros(crypto.getRandomValues(new Uint8Array(Math.max(1, Math.min(this.#prime.length - 1, 64)))));
    this.#public = withoutZeros(power(this.#generator, this.#private, this.#prime));
    return this.getPublicKey(encoding);
  }

  computeSecret(other, inputEncoding, outputEncoding) {
    return encoded(power(given(other, inputEncoding), this.#known(this.#private, 'private'), this.#prime), outputEncoding);
  }

  getPrime(encoding) {
    return encoded(this.#prime, encoding);
  }

  getGenerator(encoding) {
    return encoded(this.#generator, encoding);
  }

  getPublicKey(encoding) {
    return encoded(this.#known(this.#public, 'public'), encoding);
  }

  getPrivateKey(encoding) {
    return encoded(this.#known(this.#private, 'private'), encoding);
  }

  #known(key, name) {
    if (!key) throw failure(Error, 'ERR_CRYPTO_INVALID_STATE', `No ${name} key - did you forget to generate one?`);
    return key;
  }

  setPublicKey(key, encoding) {
    this.#public = given(key, encoding);
  }

  setPrivateKey(key, encoding) {
    this.#private = given(key, encoding);
  }
}

const asGenerator = (value, encoding) => (typeof value === 'number' ? bytesOfNumber(BigInt(value)) : given(value, encoding));

export function createDiffieHellman(prime, encoding, generator, generatorEncoding) {
  const [primeEncoding, base = 2, baseEncoding] = typeof encoding === 'string' ? [encoding, generator, generatorEncoding] : [undefined, encoding, generator];
  return new DiffieHellman(typeof prime === 'number' ? generatePrimeBytes(prime, true) : given(prime, primeEncoding), asGenerator(base, baseEncoding));
}

export function getDiffieHellman(name) {
  if (!Object.hasOwn(GROUPS, name)) throw failure(Error, 'ERR_CRYPTO_UNKNOWN_DH_GROUP', 'Unknown DH group');
  return new DiffieHellman(primeOf(name), Buffer.from([2]));
}

export class ECDH {
  #curve;
  #private;
  #public;

  constructor(name) {
    this.#curve = curveNamed(name);
  }

  static convertKey(key, name, inputEncoding, outputEncoding, format = 'uncompressed') {
    return encoded(shaped(curveNamed(name), given(key, inputEncoding), format), outputEncoding);
  }

  generateKeys(encoding, format) {
    this.#private = generateScalar(this.#curve);
    this.#public = curvePoint(this.#curve, { scalar: this.#private });
    return this.getPublicKey(encoding, format);
  }

  computeSecret(other, inputEncoding, outputEncoding) {
    let shared;
    try {
      shared = curvePoint(this.#curve, { scalar: this.#private, point: given(other, inputEncoding) });
    } catch {
      throw failure(Error, 'ERR_CRYPTO_ECDH_INVALID_PUBLIC_KEY', 'Public key is not valid for specified curve');
    }
    return encoded(shared.subarray(1, 1 + this.#curve.size), outputEncoding);
  }

  getPublicKey(encoding, format = 'uncompressed') {
    if (!this.#public) throw failure(Error, 'ERR_CRYPTO_OPERATION_FAILED', 'Failed to get ECDH public key');
    return encoded(shaped(this.#curve, this.#public, format), encoding);
  }

  getPrivateKey(encoding) {
    if (!this.#private) throw failure(Error, 'ERR_CRYPTO_OPERATION_FAILED', 'Failed to get ECDH private key');
    return encoded(withoutZeros(this.#private), encoding);
  }

  setPrivateKey(key, encoding) {
    this.#private = padded(given(key, encoding), this.#curve.size);
    this.#public = curvePoint(this.#curve, { scalar: this.#private });
  }

  setPublicKey(key, encoding) {
    this.#public = curvePoint(this.#curve, { point: given(key, encoding) });
  }
}

function shaped(curve, point, format) {
  if (!['compressed', 'uncompressed', 'hybrid'].includes(format)) throw failure(TypeError, 'ERR_CRYPTO_ECDH_INVALID_FORMAT', `Invalid ECDH format: ${format}`);
  const shape = curvePoint(curve, { point, isCompressed: format === 'compressed' });
  if (format === 'hybrid') shape[0] = 6 + (shape.at(-1) & 1);
  return shape;
}

export const createECDH = (name) => new ECDH(name);

export function diffieHellman({ privateKey, publicKey }) {
  const [own, other] = [privateMaterial(privateKey), publicMaterial(publicKey)];
  if (own.kind !== other.kind || own.curve !== other.curve || !['ec', 'x25519'].includes(own.kind)) throw failure(Error, 'ERR_CRYPTO_INCOMPATIBLE_KEY', `Incompatible key types for Diffie-Hellman: ${own.type} and ${other.type}`);
  if (own.kind === 'x25519') return MONTGOMERY.share(own.d, other.x);
  return curvePoint(own.curve, { scalar: own.d, point: other.point }).subarray(1, 1 + own.curve.size);
}
