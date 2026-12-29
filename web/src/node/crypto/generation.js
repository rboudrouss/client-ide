import { Buffer } from '../buffer.js';
import { bytesOf, later } from '../hashes.js';
import { curveNamed } from './curves.js';
import { padded, withoutZeros } from './der.js';
import { failure } from './errors.js';
import { ecPrivate, octetPrivate } from './key-formats.js';
import { createPrivateKey, createPublicKey, createSecretKey, keyObject } from './keys.js';
import { generatePrimeBytes, generateRsa, generateScalar, isPrime } from './primitives.js';

const CHECKS = 40;
const random = (size) => Buffer.from(crypto.getRandomValues(new Uint8Array(size)));
const numberOf = (bytes) => BigInt(`0x${Buffer.from(bytes).toString('hex')}`);

const GENERATORS = {
  rsa({ modulusLength, publicExponent = 65537 }, type = 'rsa') {
    const key = Object.fromEntries(Object.entries(generateRsa(modulusLength, publicExponent)).map(([name, bytes]) => [name, withoutZeros(bytes)]));
    return { kind: 'rsa', type, ...key, e: withoutZeros(Buffer.from(publicExponent.toString(16).padStart(8, '0'), 'hex')) };
  },
  'rsa-pss': (options) => GENERATORS.rsa(options, 'rsa-pss'),
  ec({ namedCurve }) {
    const curve = curveNamed(namedCurve);
    return ecPrivate(curve, generateScalar(curve));
  },
  ed25519: () => octetPrivate('ed25519', random(32)),
  x25519: () => octetPrivate('x25519', random(32)),
};

function pairOf(privateKey, { publicKeyEncoding, privateKeyEncoding } = {}) {
  const publicKey = createPublicKey(privateKey);
  return { publicKey: publicKeyEncoding ? publicKey.export(publicKeyEncoding) : publicKey, privateKey: privateKeyEncoding ? privateKey.export(privateKeyEncoding) : privateKey };
}

function check(type, options) {
  if (!Object.hasOwn(GENERATORS, type)) throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', `The argument 'type' must be a supported key type. Received '${type}'`);
  if (type.startsWith('rsa') && !Number.isInteger(options?.modulusLength)) throw failure(TypeError, 'ERR_INVALID_ARG_TYPE', 'The "options.modulusLength" property must be of type number.');
}

export function generateKeyPairSync(type, options) {
  check(type, options);
  return pairOf(keyObject(GENERATORS[type](options)), options);
}

async function generateRsaLater({ modulusLength, publicExponent = 65537 }) {
  const exponent = Uint8Array.from(withoutZeros(Buffer.from(publicExponent.toString(16).padStart(8, '0'), 'hex')));
  const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength, publicExponent: exponent }, true, ['sign']);
  return createPrivateKey({ key: Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)), format: 'der', type: 'pkcs8' });
}

export function generateKeyPair(type, options, callback) {
  const [settings, answer] = typeof options === 'function' ? [undefined, options] : [options, callback];
  check(type, settings);
  const generated = type === 'rsa' ? generateRsaLater(settings).catch(() => keyObject(GENERATORS.rsa(settings))) : Promise.resolve().then(() => keyObject(GENERATORS[type](settings)));
  generated.then((key) => pairOf(key, settings)).then(({ publicKey, privateKey }) => queueMicrotask(() => answer(null, publicKey, privateKey)), (error) => queueMicrotask(() => answer(error)));
}

export const generateKeySync = (type, { length }) => {
  if (!['hmac', 'aes'].includes(type)) throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', `The argument 'type' must be a supported key type. Received '${type}'`);
  return createSecretKey(random(Math.floor(length / 8)));
};
export const generateKey = later(generateKeySync);

export function generatePrimeSync(size, { safe = false, bigint = false, add, rem } = {}) {
  const [step, rest] = [add, rem].map((value) => (value === undefined || typeof value === 'bigint' ? value : numberOf(bytesOf(value))));
  let prime;
  do {
    prime = numberOf(generatePrimeBytes(size, safe));
    if (step) for (prime += (rest ?? 1n) - (prime % step); prime > step && !checkPrimeSync(prime); prime -= step);
  } while (prime.toString(2).length !== size || !checkPrimeSync(prime));
  return bigint ? prime : Uint8Array.from(padded(Buffer.from(prime.toString(16).padStart(Math.ceil(size / 8) * 2, '0'), 'hex'), Math.ceil(size / 8))).buffer;
}
export const generatePrime = (size, options, callback) => (typeof options === 'function' ? later(generatePrimeSync)(size, options) : later(generatePrimeSync)(size, options, callback));

export function checkPrimeSync(candidate, { checks = 0 } = {}) {
  const bytes = typeof candidate === 'bigint' ? Buffer.from(candidate.toString(16).padStart(2 * Math.ceil(candidate.toString(16).length / 2), '0'), 'hex') : bytesOf(candidate);
  return isPrime(bytes, checks || CHECKS);
}
export const checkPrime = (candidate, options, callback) => (typeof options === 'function' ? later(checkPrimeSync)(candidate, options) : later(checkPrimeSync)(candidate, options, callback));
