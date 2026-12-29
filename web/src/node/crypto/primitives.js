import { Buffer } from '../buffer.js';
import { failure } from './errors.js';
import { withMemory } from './native.js';

const failed = (operation) => failure(Error, 'ERR_CRYPTO_OPERATION_FAILED', `${operation} failed`);

function compute(operation, size, run) {
  return withMemory((native, memory) => {
    const result = memory.room(size);
    const status = run(native, memory, result);
    if (status < 0) throw failed(operation);
    return Buffer.from(memory.taken(result, status > 0 ? status : size));
  });
}

export const power = (base, exponent, modulus) => compute('Exponentiation', modulus.length, (native, { placeAll }, result) => native.power(placeAll(base, exponent, modulus), result));

export function privatePower(key, value) {
  const { n, d, p, q, dp, dq, qi } = key;
  if (!p) return power(value, d, n);
  return compute('Exponentiation', n.length, (native, { placeAll }, result) => native.private_power(placeAll(value, p, q, dp, dq, qi), result, n.length));
}

export function generateRsa(bits, exponent) {
  const size = Math.ceil(bits / 8);
  const parts = compute('Key generation', size * 7, (native, _, result) => native.rsa_generate(bits, exponent, result));
  return Object.fromEntries(['n', 'p', 'q', 'd', 'dp', 'dq', 'qi'].map((name, i) => [name, parts.subarray(i * size, (i + 1) * size)]));
}

export const generatePrimeBytes = (bits, isSafe) => compute('Prime generation', Math.ceil(bits / 8), (native, _, result) => native.prime_generate(bits, isSafe ? 1 : 0, result));
export const isPrime = (bytes, rounds) => withMemory((native, { placeAll }) => native.prime_check(placeAll(bytes), rounds) === 0);

export const generateScalar = ({ id, size }) => compute('Key generation', size, (native, _, result) => native.ec_generate(id, result, size));
export const curvePoint = ({ id, size }, { scalar, point, isCompressed = false }) => compute('Point multiplication', 1 + 2 * size, (native, { placeAll }, result) => native.ec_point(id, placeAll(scalar, point), isCompressed ? 1 : 0, result, 1 + 2 * size));
export const signOnCurve = ({ id, size }, secret, digest) => compute('Signature', 2 * size, (native, { placeAll }, result) => native.ec_sign(id, placeAll(secret, digest), result, size));
export const verifyOnCurve = ({ id }, point, digest, r, s) => withMemory((native, { placeAll }) => native.ec_verify(id, placeAll(point, digest, r, s)) === 0);

export const EDWARDS = {
  publicOf: (seed) => compute('Key generation', 32, (native, { place }, result) => native.ed25519_public(place(seed), result)),
  sign: (seed, message) => compute('Signature', 64, (native, { place }, result) => native.ed25519_sign(place(seed), place(message), message.length, result)),
  verify: (key, message, signature) => signature.length === 64 && withMemory((native, { place }) => native.ed25519_verify(place(key), place(message), message.length, place(signature)) === 0),
};
export const MONTGOMERY = {
  publicOf: (secret) => compute('Key generation', 32, (native, { place }, result) => native.x25519_public(place(secret), result)),
  share: (secret, key) => compute('Key agreement', 32, (native, { place }, result) => native.x25519(place(secret), place(key), result)),
};

export const argon2 = (algorithm, given, { parallelism, memory, passes, tagLength }) => compute('Argon2', tagLength, (native, { placeAll }, result) => native.argon2(algorithm, placeAll(...given), parallelism, memory, passes, result, tagLength));
