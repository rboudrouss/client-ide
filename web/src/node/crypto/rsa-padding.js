import { Buffer } from '../buffer.js';
import { createHash } from '../hashes.js';
import { nothing, object, octets, sequence } from './der.js';
import { sslFailure } from './errors.js';

const DIGESTS = {
  md5: '1.2.840.113549.2.5', sha1: '1.3.14.3.2.26', ripemd160: '1.3.36.3.2.1', rmd160: '1.3.36.3.2.1',
  sha256: '2.16.840.1.101.3.4.2.1', sha384: '2.16.840.1.101.3.4.2.2', sha512: '2.16.840.1.101.3.4.2.3', sha224: '2.16.840.1.101.3.4.2.4',
  'sha3-224': '2.16.840.1.101.3.4.2.7', 'sha3-256': '2.16.840.1.101.3.4.2.8', 'sha3-384': '2.16.840.1.101.3.4.2.9', 'sha3-512': '2.16.840.1.101.3.4.2.10',
};
const TRAILER = 0xbc;

export const [PKCS1, NO_PADDING, OAEP, PSS] = [1, 3, 4, 6];
export const digestName = (name) => name.toLowerCase().replace(/^rsa-/, '').replace(/^(sha)-(?=\d)/, '$1');

const hash = (name, ...parts) => parts.reduce((digest, part) => digest.update(part), createHash(name)).digest();
const xor = (first, second) => Buffer.from(first.map((byte, i) => byte ^ second[i]));
const random = (size) => Buffer.from(crypto.getRandomValues(new Uint8Array(size)));
const tooLarge = () => sslFailure('ERR_OSSL_RSA_DATA_TOO_LARGE_FOR_KEY_SIZE', '0200006E', 'rsa routines', 'data too large for key size');
const undecodable = () => sslFailure('ERR_OSSL_RSA_OAEP_DECODING_ERROR', '02000079', 'rsa routines', 'oaep decoding error');

function mask(name, seed, size) {
  const parts = [];
  for (let length = 0; length < size; length += parts.at(-1).length) {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(parts.length);
    parts.push(hash(name, seed, counter));
  }
  return Buffer.concat(parts).subarray(0, size);
}

function filled(kind, message, size) {
  const room = size - message.length - 3;
  if (room < 8) throw tooLarge();
  const filling = kind === 1 ? Buffer.alloc(room, 0xff) : Buffer.from(random(room).map((byte) => byte || 1));
  return Buffer.concat([Buffer.from([0, kind]), filling, Buffer.from([0]), message]);
}

export const digestInfo = (name, digest) => sequence(sequence(object(DIGESTS[digestName(name)]), nothing), octets(digest));

export const pkcs1 = {
  forSignature: (message, size) => filled(1, message, size),
  forEncryption: (message, size) => filled(2, message, size),
  remove(kind, padded) {
    const end = padded.indexOf(0, 2);
    if (padded[0] !== 0 || padded[1] !== kind || end < 10) throw sslFailure('ERR_OSSL_RSA_PADDING_CHECK_FAILED', '02000072', 'rsa routines', 'padding check failed');
    return padded.subarray(end + 1);
  },
};

export const oaep = {
  add(message, size, { oaepHash = 'sha1', oaepLabel = '' }) {
    const label = hash(oaepHash, oaepLabel);
    const room = size - message.length - 2 * label.length - 2;
    if (room < 0) throw tooLarge();
    const data = Buffer.concat([label, Buffer.alloc(room), Buffer.from([1]), message]);
    const seed = random(label.length);
    const maskedData = xor(data, mask(oaepHash, seed, data.length));
    return Buffer.concat([Buffer.from([0]), xor(seed, mask(oaepHash, maskedData, seed.length)), maskedData]);
  },
  remove(padded, { oaepHash = 'sha1', oaepLabel = '' }) {
    const label = hash(oaepHash, oaepLabel);
    const [maskedSeed, maskedData] = [padded.subarray(1, 1 + label.length), padded.subarray(1 + label.length)];
    const seed = xor(maskedSeed, mask(oaepHash, maskedData, label.length));
    const data = xor(maskedData, mask(oaepHash, seed, maskedData.length));
    const end = data.indexOf(1, label.length);
    if (padded[0] !== 0 || !data.subarray(0, label.length).equals(label) || end < 0 || data.subarray(label.length, end).some(Boolean)) throw undecodable();
    return data.subarray(end + 1);
  },
};

const pssSize = (bits) => Math.ceil((bits - 1) / 8);
const topBits = (bits) => 0xff >> (8 * pssSize(bits) - (bits - 1));

export const pss = {
  sign(name, digest, bits, saltLength) {
    const size = pssSize(bits);
    const longest = size - digest.length - 2;
    const salt = random({ '-1': digest.length, '-2': longest }[saltLength] ?? saltLength);
    if (salt.length > longest) throw sslFailure('ERR_OSSL_RSA_DATA_TOO_LARGE_FOR_KEY_SIZE', '0200006E', 'rsa routines', 'data too large for key size');
    const digested = hash(name, Buffer.alloc(8), digest, salt);
    const data = Buffer.concat([Buffer.alloc(longest - salt.length), Buffer.from([1]), salt]);
    const masked = xor(data, mask(name, digested, data.length));
    masked[0] &= topBits(bits);
    return Buffer.concat([masked, digested, Buffer.from([TRAILER])]);
  },
  verify(name, digest, bits, saltLength, signed) {
    const size = pssSize(bits);
    const encoded = signed.subarray(signed.length - size);
    const digested = encoded.subarray(size - digest.length - 1, size - 1);
    const masked = encoded.subarray(0, size - digest.length - 1);
    if (encoded.at(-1) !== TRAILER || masked[0] & ~topBits(bits)) return false;
    const data = xor(masked, mask(name, digested, masked.length));
    data[0] &= topBits(bits);
    const start = data.findIndex(Boolean);
    if (data[start] !== 1) return false;
    const salt = data.subarray(start + 1);
    const expected = { '-1': digest.length, '-2': salt.length }[saltLength] ?? saltLength;
    return salt.length === expected && hash(name, Buffer.alloc(8), digest, salt).equals(digested);
  },
};
