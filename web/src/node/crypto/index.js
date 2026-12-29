import { bytesOf, createHash, createHmac, getHashes, Hash, hkdfSync, Hmac, later, pbkdf2Sync, scryptSync } from '../hashes.js';
import { X509Certificate } from './certificate.js';
import { Cipher, getCipherInfo, getCiphers } from './ciphers.js';
import { getCurves } from './curves.js';
import { privateDecrypt, privateEncrypt, publicDecrypt, publicEncrypt } from './encryption.js';
import { failure } from './errors.js';
import { createDiffieHellman, createECDH, DiffieHellman, diffieHellman, ECDH, getDiffieHellman } from './exchange.js';
import { checkPrime, checkPrimeSync, generateKey, generateKeyPair, generateKeyPairSync, generateKeySync, generatePrime, generatePrimeSync } from './generation.js';
import { createPrivateKey, createPublicKey, createSecretKey, KeyObject, secretBytes } from './keys.js';
import { argon2 as computeArgon2 } from './primitives.js';
import { randomBytes, randomFill, randomFillSync, randomInt, randomUUIDv7 } from './random.js';
import { createSign, createVerify, Sign, sign, Verify, verify } from './signatures.js';

const ARGON2 = ['argon2d', 'argon2i', 'argon2id'];

class Cipheriv extends Cipher {
  constructor(name, key, vector, options) {
    super(name, secretBytes(key), vector, options, true);
  }
}

class Decipheriv extends Cipher {
  constructor(name, key, vector, options) {
    super(name, secretBytes(key), vector, options, false);
  }
}

function argon2Sync(algorithm, { message, nonce, secret = '', associatedData = '', ...parameters }) {
  if (!ARGON2.includes(algorithm)) throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', `The argument 'algorithm' must be one of: ${ARGON2.join(', ')}. Received '${algorithm}'`);
  return computeArgon2(ARGON2.indexOf(algorithm), [message, nonce, secret, associatedData].map((data) => bytesOf(data)), parameters);
}

const derived = {
  argon2Sync,
  hkdfSync: (name, key, ...others) => hkdfSync(name, secretBytes(key), ...others),
  pbkdf2Sync,
  scryptSync,
};

function timingSafeEqual(first, second) {
  const [own, other] = [first, second].map((data) => bytesOf(data));
  if (own.length !== other.length) throw failure(RangeError, 'ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH', 'Input buffers must have the same byte length');
  return own.reduce((difference, byte, i) => difference | (byte ^ other[i]), 0) === 0;
}

export default {
  ...derived,
  ...Object.fromEntries(Object.entries(derived).map(([name, run]) => [name.replace(/Sync$/, ''), later(run)])),
  Cipheriv,
  Decipheriv,
  DiffieHellman,
  DiffieHellmanGroup: DiffieHellman,
  ECDH,
  Hash,
  Hmac,
  KeyObject,
  Sign,
  Verify,
  X509Certificate,
  checkPrime,
  checkPrimeSync,
  createCipheriv: (...given) => new Cipheriv(...given),
  createDecipheriv: (...given) => new Decipheriv(...given),
  createDiffieHellman,
  createDiffieHellmanGroup: getDiffieHellman,
  createECDH,
  createHash,
  createHmac: (name, key) => createHmac(name, secretBytes(key)),
  createPrivateKey,
  createPublicKey,
  createSecretKey,
  createSign,
  createVerify,
  diffieHellman,
  generateKey,
  generateKeyPair,
  generateKeyPairSync,
  generateKeySync,
  generatePrime,
  generatePrimeSync,
  getCipherInfo,
  getCiphers,
  getCurves,
  getDiffieHellman,
  getHashes,
  getRandomValues: (array) => crypto.getRandomValues(array),
  hash: (name, data, encoding = 'hex') => createHash(name).update(data).digest(encoding?.outputEncoding ?? encoding),
  privateDecrypt,
  privateEncrypt,
  pseudoRandomBytes: randomBytes,
  publicDecrypt,
  publicEncrypt,
  randomBytes,
  randomFill,
  randomFillSync,
  randomInt,
  randomUUID: () => crypto.randomUUID(),
  randomUUIDv7,
  sign,
  subtle: crypto.subtle,
  timingSafeEqual,
  verify,
  webcrypto: crypto,
};
