import { Writable } from '@jspm/core/nodelibs/stream';
import { Buffer } from '../buffer.js';
import { bytesOf, createHash, later } from '../hashes.js';
import { integer, read, sequence } from './der.js';
import { failure, sslFailure } from './errors.js';
import { privateMaterial, publicMaterial } from './keys.js';
import { EDWARDS, power, privatePower, signOnCurve, verifyOnCurve } from './primitives.js';
import { digestInfo, digestName, pkcs1, PKCS1, pss, PSS } from './rsa-padding.js';

const AUTOMATIC_SALT = -2;
const DEFAULT_DIGEST = 'sha256';

const bitsOf = (n) => n.length * 8 - Math.clz32(n[0]) + 24;
const optionsOf = (key) => (typeof key === 'object' && key !== null && !ArrayBuffer.isView(key) ? key : {});
const defaultPadding = ({ type }) => (type === 'rsa-pss' ? PSS : PKCS1);
const wrongKey = () => sslFailure('ERR_OSSL_EVP_OPERATION_NOT_SUPPORTED_FOR_THIS_KEYTYPE', '03000096', 'digital envelope routines', 'operation not supported for this keytype');

function signDigest(key, name, digest, options) {
  if (key.kind === 'ec') {
    const signature = signOnCurve(key.curve, key.d, digest);
    if (options.dsaEncoding === 'ieee-p1363') return signature;
    return sequence(integer(signature.subarray(0, key.curve.size)), integer(signature.subarray(key.curve.size)));
  }
  if (key.kind !== 'rsa') throw wrongKey();
  const { padding = defaultPadding(key), saltLength = AUTOMATIC_SALT } = options;
  const encoded = padding === PSS ? pss.sign(name, digest, bitsOf(key.n), saltLength) : pkcs1.forSignature(digestInfo(name, digest), key.n.length);
  return privatePower(key, encoded);
}

function halvesOf(signature, { size }, dsaEncoding) {
  if (dsaEncoding === 'ieee-p1363') return signature.length === 2 * size && [signature.subarray(0, size), signature.subarray(size)];
  try {
    return read(signature).children.map(({ content }) => content);
  } catch {
    return undefined;
  }
}

function verifyDigest(key, name, digest, options, signature) {
  if (key.kind === 'ec') {
    const halves = halvesOf(signature, key.curve, options.dsaEncoding);
    return halves?.length === 2 && verifyOnCurve(key.curve, key.point, digest, ...halves);
  }
  if (key.kind !== 'rsa') throw wrongKey();
  const { padding = defaultPadding(key), saltLength = AUTOMATIC_SALT } = options;
  if (signature.length !== key.n.length) return false;
  const opened = power(signature, key.e, key.n);
  if (padding === PSS) return pss.verify(name, digest, bitsOf(key.n), saltLength, opened);
  return opened.equals(pkcs1.forSignature(digestInfo(name, digest), key.n.length));
}

const hashOf = (algorithm, data) => createHash(algorithm).update(data).digest();

function signNow(algorithm, data, given) {
  const [key, bytes] = [privateMaterial(given), bytesOf(data)];
  if (key.kind === 'ed25519') {
    if (algorithm) throw sslFailure('ERR_OSSL_EVP_INVALID_DIGEST', '1C80007A', 'Provider routines', 'invalid digest');
    return EDWARDS.sign(key.d, bytes);
  }
  const name = digestName(algorithm ?? DEFAULT_DIGEST);
  return signDigest(key, name, hashOf(name, bytes), optionsOf(given));
}

function verifyNow(algorithm, data, given, signature) {
  const [key, bytes, signed] = [publicMaterial(given), bytesOf(data), Buffer.from(bytesOf(signature))];
  if (key.kind === 'ed25519') return EDWARDS.verify(key.x, bytes, signed);
  const name = digestName(algorithm ?? DEFAULT_DIGEST);
  return verifyDigest(key, name, hashOf(name, bytes), optionsOf(given), signed);
}

export const sign = (algorithm, data, key, callback) => (callback ? later(signNow)(algorithm, data, key, callback) : signNow(algorithm, data, key));
export const verify = (algorithm, data, key, signature, callback) => (callback ? later(verifyNow)(algorithm, data, key, signature, callback) : verifyNow(algorithm, data, key, signature));

class Digesting extends Writable {
  constructor(algorithm, options) {
    super(options);
    this._name = digestName(algorithm);
    try {
      this._hash = createHash(this._name);
    } catch {
      throw failure(Error, 'ERR_CRYPTO_INVALID_DIGEST', `Invalid digest: ${algorithm}`);
    }
  }

  update(data, encoding) {
    this._hash.update(data, encoding);
    return this;
  }

  _write(chunk, encoding, callback) {
    this.update(chunk, encoding);
    callback();
  }
}

export class Sign extends Digesting {
  sign(key, encoding) {
    if (!key) throw failure(Error, 'ERR_CRYPTO_SIGN_KEY_REQUIRED', 'No key provided to sign');
    const signature = signDigest(privateMaterial(key), this._name, this._hash.digest(), optionsOf(key));
    return encoding && encoding !== 'buffer' ? signature.toString(encoding) : signature;
  }
}

export class Verify extends Digesting {
  verify(key, signature, encoding) {
    return verifyDigest(publicMaterial(key), this._name, this._hash.digest(), optionsOf(key), Buffer.from(bytesOf(signature, encoding)));
  }
}

export const createSign = (algorithm, options) => new Sign(algorithm, options);
export const createVerify = (algorithm, options) => new Verify(algorithm, options);
