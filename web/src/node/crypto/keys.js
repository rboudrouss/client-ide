import { Buffer } from '../buffer.js';
import { bytesOf } from '../hashes.js';
import { failure, wrongArgument } from './errors.js';
import { readDer, readJwk, readPem, unsupported, writeKey } from './key-formats.js';

const CODE = /^ERR_(?!OUT_OF_RANGE)/;
let materialOf;

export class KeyObject {
  #type;
  #material;

  static {
    materialOf = (key) => key.#material;
  }

  constructor(type, material) {
    if (!['secret', 'public', 'private'].includes(type)) throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', `The argument 'type' is invalid. Received ${type}`);
    this.#type = type;
    this.#material = material;
  }

  get type() {
    return this.#type;
  }

  equals(other) {
    if (!(other instanceof KeyObject)) throw wrongArgument('otherKeyObject', 'an instance of KeyObject', other);
    const bytes = (key) => (key.type === 'secret' ? key.export() : key.export({ format: 'der', type: key.type === 'public' ? 'spki' : 'pkcs8' }));
    return this.type === other.type && bytes(this).equals(bytes(other));
  }
}

class SecretKeyObject extends KeyObject {
  constructor(bytes) {
    super('secret', bytes);
  }

  get symmetricKeySize() {
    return materialOf(this).length;
  }

  export({ format = 'buffer' } = {}) {
    const bytes = materialOf(this);
    return format === 'jwk' ? { kty: 'oct', k: bytes.toString('base64url') } : Buffer.from(bytes);
  }
}

class AsymmetricKeyObject extends KeyObject {
  get asymmetricKeyType() {
    return materialOf(this).type;
  }

  get asymmetricKeyDetails() {
    const { kind, n, e, curve } = materialOf(this);
    if (kind === 'rsa') return { modulusLength: BigInt(`0x${n.toString('hex')}`).toString(2).length, publicExponent: BigInt(`0x${e.toString('hex')}`) };
    return curve ? { namedCurve: curve.name } : {};
  }

  export(options) {
    return writeKey(materialOf(this), options, this.type === 'private');
  }
}

class PublicKeyObject extends AsymmetricKeyObject {
  constructor(material) {
    super('public', material);
  }
}

class PrivateKeyObject extends AsymmetricKeyObject {
  constructor(material) {
    super('private', material);
  }
}

function withoutSecrets({ kind, type, n, e, curve, point, x }) {
  if (kind === 'rsa') return { kind, type, n, e };
  return kind === 'ec' ? { kind, type, curve, point } : { kind, type, x };
}

const isData = (value) => typeof value === 'string' || ArrayBuffer.isView(value) || value instanceof ArrayBuffer;

function parse(input, isPrivate) {
  const { key, format = 'pem', type, passphrase, encoding } = isData(input) ? { key: input } : input ?? {};
  if (format === 'jwk') return readJwk(key, isPrivate);
  if (!isData(key)) throw wrongArgument('key', 'of type string or an instance of ArrayBuffer, Buffer, TypedArray, DataView, KeyObject, or CryptoKey', key);
  try {
    if (format === 'der') return readDer(bytesOf(key, encoding), type, passphrase, isPrivate);
    return readPem(Buffer.from(bytesOf(key, encoding)).toString('latin1'), passphrase, isPrivate);
  } catch (error) {
    throw CODE.test(error.code) ? error : unsupported();
  }
}

const objectIn = (input) => [input, input?.key].find((value) => value instanceof KeyObject);

export function privateMaterial(input) {
  const key = objectIn(input);
  if (!key) return parse(input, true);
  if (key.type !== 'private') throw failure(TypeError, 'ERR_CRYPTO_INVALID_KEY_OBJECT_TYPE', `Invalid key object type ${key.type}, expected private.`);
  return materialOf(key);
}

export function publicMaterial(input) {
  const key = objectIn(input);
  if (!key) return withoutSecrets(parse(input, false));
  if (key.type === 'secret') throw failure(TypeError, 'ERR_CRYPTO_INVALID_KEY_OBJECT_TYPE', 'Invalid key object type secret, expected private or public.');
  return withoutSecrets(materialOf(key));
}

export function secretBytes(key, encoding) {
  if (!(key instanceof KeyObject)) return bytesOf(key, encoding);
  if (key.type !== 'secret') throw failure(TypeError, 'ERR_CRYPTO_INVALID_KEY_OBJECT_TYPE', `Invalid key object type ${key.type}, expected secret.`);
  return materialOf(key);
}

export const keyObject = (material) => (material.d ? new PrivateKeyObject(material) : new PublicKeyObject(material));
export const createSecretKey = (key, encoding) => new SecretKeyObject(Buffer.from(bytesOf(key, encoding)));
export const createPrivateKey = (input) => new PrivateKeyObject(privateMaterial(input instanceof KeyObject ? {} : input));
export function createPublicKey(input) {
  const key = objectIn(input);
  if (key && key.type !== 'private') throw failure(TypeError, 'ERR_CRYPTO_INVALID_KEY_OBJECT_TYPE', `Invalid key object type ${key.type}, expected private.`);
  return new PublicKeyObject(publicMaterial(input));
}
