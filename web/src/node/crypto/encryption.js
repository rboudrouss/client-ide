import { Buffer } from '../buffer.js';
import { bytesOf } from '../hashes.js';
import { padded } from './der.js';
import { sslFailure } from './errors.js';
import { privateMaterial, publicMaterial } from './keys.js';
import { power, privatePower } from './primitives.js';
import { NO_PADDING, OAEP, oaep, PKCS1, pkcs1 } from './rsa-padding.js';

const optionsOf = (key) => (typeof key === 'object' && key !== null && !ArrayBuffer.isView(key) ? key : {});

function whole(message, size) {
  if (message.length !== size) throw sslFailure('ERR_OSSL_RSA_DATA_TOO_SMALL_FOR_KEY_SIZE', '0200007A', 'rsa routines', 'data too small for key size');
  return message;
}

function encrypt(key, data, { padding, ...options }, run, addPkcs1) {
  const [message, size] = [Buffer.from(bytesOf(data, options.encoding)), key.n.length];
  const encoded = { [PKCS1]: () => addPkcs1(message, size), [NO_PADDING]: () => whole(message, size), [OAEP]: () => oaep.add(message, size, options) }[padding]();
  return run(encoded);
}

function decrypt(key, data, { padding, ...options }, run, kind) {
  const opened = run(padded(bytesOf(data, options.encoding), key.n.length));
  return Buffer.from({ [PKCS1]: () => pkcs1.remove(kind, opened), [NO_PADDING]: () => opened, [OAEP]: () => oaep.remove(opened, options) }[padding]());
}

const openly = ({ e, n }) => (value) => power(value, e, n);
const secretly = (key) => (value) => privatePower(key, value);

export function publicEncrypt(given, data) {
  const key = publicMaterial(given);
  return encrypt(key, data, { padding: OAEP, ...optionsOf(given) }, openly(key), pkcs1.forEncryption);
}

export function privateDecrypt(given, data) {
  const key = privateMaterial(given);
  return decrypt(key, data, { padding: OAEP, ...optionsOf(given) }, secretly(key), 2);
}

export function privateEncrypt(given, data) {
  const key = privateMaterial(given);
  return encrypt(key, data, { padding: PKCS1, ...optionsOf(given) }, secretly(key), pkcs1.forSignature);
}

export function publicDecrypt(given, data) {
  const key = publicMaterial(given);
  return decrypt(key, data, { padding: PKCS1, ...optionsOf(given) }, openly(key), 1);
}
