import { Buffer } from '../buffer.js';
import { bytesOf, createHash, pbkdf2Sync, scryptSync } from '../hashes.js';
import { getCipherInfo, transformOnce } from './ciphers.js';
import { CURVES, curveNamed } from './curves.js';
import { bitString, explicit, integer, nothing, object, octets, padded, read, SEQUENCE, sequence, withoutZeros, write } from './der.js';
import { failure, sslFailure } from './errors.js';
import { curvePoint, EDWARDS, MONTGOMERY } from './primitives.js';

const [RSA, RSA_PSS, EC] = ['1.2.840.113549.1.1.1', '1.2.840.113549.1.1.10', '1.2.840.10045.2.1'];
const OCTET_KEYS = {
  ed25519: { oid: '1.3.101.112', jwk: 'Ed25519', publicOf: EDWARDS.publicOf },
  x25519: { oid: '1.3.101.110', jwk: 'X25519', publicOf: MONTGOMERY.publicOf },
};
const [PBES2, PBKDF2, SCRYPT] = ['1.2.840.113549.1.5.13', '1.2.840.113549.1.5.12', '1.3.6.1.4.1.11591.4.11'];
const MACS = { '1.2.840.113549.2.7': 'sha1', '1.2.840.113549.2.8': 'sha224', '1.2.840.113549.2.9': 'sha256', '1.2.840.113549.2.10': 'sha384', '1.2.840.113549.2.11': 'sha512' };
const CIPHER_OIDS = { '2.16.840.1.101.3.4.1.2': 'aes-128-cbc', '2.16.840.1.101.3.4.1.22': 'aes-192-cbc', '2.16.840.1.101.3.4.1.42': 'aes-256-cbc', '1.2.840.113549.3.7': 'des-ede3-cbc' };
const ITERATIONS = 2048;
const RSA_PARTS = ['n', 'e', 'd', 'p', 'q', 'dp', 'dq', 'qi'];
const PEM = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;

export const unsupported = () => sslFailure('ERR_OSSL_UNSUPPORTED', '1E08010C', 'DECODER routines', 'unsupported');
const invalidJwk = (message = 'Invalid JWK data') => failure(Error, 'ERR_CRYPTO_INVALID_JWK', message);
const noPassphrase = () => failure(TypeError, 'ERR_MISSING_PASSPHRASE', 'Passphrase required for encrypted key');

const rsaFrom = (values, type = 'rsa') => ({ kind: 'rsa', type, ...Object.fromEntries(values.map((value, i) => [RSA_PARTS[i], value.number])) });
const octetPublic = (type, x) => ({ kind: type, type, x: Buffer.from(x) });
const octetPrivate = (type, d) => ({ kind: type, type, d: Buffer.from(d), x: OCTET_KEYS[type].publicOf(d) });
const ecPublic = (curve, point) => ({ kind: 'ec', type: 'ec', curve, point: curvePoint(curve, { point }) });
const ecPrivate = (curve, d) => ({ kind: 'ec', type: 'ec', curve, d: padded(d, curve.size), point: curvePoint(curve, { scalar: d }) });
const curveOf = (oid) => CURVES.find((curve) => curve.oid === oid) ?? curveNamed(oid);
const octetType = (oid) => Object.keys(OCTET_KEYS).find((type) => OCTET_KEYS[type].oid === oid);

function algorithmOf(value) {
  const [oid, parameters] = value.children;
  return { oid: oid.oid, parameters };
}

const readers = {
  spki(bytes) {
    const [algorithm, key] = read(bytes).children;
    const { oid, parameters } = algorithmOf(algorithm);
    if (oid === RSA || oid === RSA_PSS) return rsaFrom(read(key.bits).children, oid === RSA ? 'rsa' : 'rsa-pss');
    if (oid === EC) return ecPublic(curveOf(parameters.oid), key.bits);
    return octetPublic(octetType(oid), key.bits);
  },
  pkcs1Public: (bytes) => rsaFrom(read(bytes).children),
  pkcs1: (bytes) => rsaFrom(read(bytes).children.slice(1, 9)),
  sec1(bytes, known) {
    const [, d, ...others] = read(bytes).children;
    const named = others.find(({ tag }) => tag === explicit(0))?.children[0].oid;
    return ecPrivate(known ?? curveOf(named), d.content);
  },
  pkcs8(bytes, passphrase) {
    const [first, second, key] = read(bytes).children;
    if (first.tag === SEQUENCE) return readers.pkcs8(decryptPkcs8(first, second.content, passphrase));
    const { oid, parameters } = algorithmOf(second);
    if (oid === RSA || oid === RSA_PSS) return { ...readers.pkcs1(key.content), type: oid === RSA ? 'rsa' : 'rsa-pss' };
    if (oid === EC) return readers.sec1(key.content, curveOf(parameters.oid));
    return octetPrivate(octetType(oid), read(key.content).content);
  },
  certificate(bytes) {
    const parts = read(bytes).children[0].children;
    return readers.spki(parts[parts[0].tag === explicit(0) ? 6 : 5].whole);
  },
};

function derivedKey(derivation, passphrase, keyLength) {
  const { oid, parameters } = algorithmOf(derivation);
  const [salt, ...others] = parameters.children;
  if (oid === SCRYPT) {
    const [N, r, p] = others.map((value) => parseInt(value.number.toString('hex'), 16));
    return scryptSync(passphrase, salt.content, keyLength, { N, r, p, maxmem: 2 ** 31 });
  }
  if (oid !== PBKDF2) throw unsupported();
  const iterations = parseInt(others[0].number.toString('hex'), 16);
  const mac = others.find(({ tag }) => tag === SEQUENCE);
  return pbkdf2Sync(passphrase, salt.content, iterations, keyLength, mac ? MACS[mac.children[0].oid] : 'sha1');
}

function decryptPkcs8(scheme, data, passphrase) {
  const { oid, parameters } = algorithmOf(scheme);
  if (oid !== PBES2) throw unsupported();
  if (passphrase === undefined || passphrase === null) throw noPassphrase();
  const [derivation, encryption] = parameters.children;
  const { oid: cipherOid, parameters: vector } = algorithmOf(encryption);
  const cipher = CIPHER_OIDS[cipherOid];
  if (!cipher) throw unsupported();
  return transformOnce(cipher, derivedKey(derivation, passphrase, getCipherInfo(cipher).keyLength), vector.content, data, false);
}

function encryptPkcs8(data, name, passphrase) {
  const cipher = Object.entries(CIPHER_OIDS).find(([, each]) => each === name.toLowerCase());
  if (!cipher) throw failure(Error, 'ERR_CRYPTO_UNKNOWN_CIPHER', 'Unknown cipher');
  const { keyLength, ivLength } = getCipherInfo(cipher[1]);
  const [salt, vector] = [16, ivLength].map((size) => Buffer.from(crypto.getRandomValues(new Uint8Array(size))));
  const key = pbkdf2Sync(passphrase, salt, ITERATIONS, keyLength, 'sha256');
  const derivation = sequence(object(PBKDF2), sequence(octets(salt), integer(ITERATIONS), sequence(object('1.2.840.113549.2.9'), nothing)));
  const scheme = sequence(object(PBES2), sequence(derivation, sequence(object(cipher[0]), octets(vector))));
  return sequence(scheme, octets(transformOnce(cipher[1], key, vector, data, true)));
}

function keyOfHeader(passphrase, salt, size) {
  let [key, last] = [Buffer.alloc(0), Buffer.alloc(0)];
  while (key.length < size) {
    last = createHash('md5').update(Buffer.concat([last, Buffer.from(bytesOf(passphrase)), salt.subarray(0, 8)])).digest();
    key = Buffer.concat([key, last]);
  }
  return key.subarray(0, size);
}

function decryptPem(headers, data, passphrase) {
  const [, name, vector] = /DEK-Info: ([^,\s]+),([0-9A-F]+)/i.exec(headers);
  if (passphrase === undefined || passphrase === null) throw noPassphrase();
  const salt = Buffer.from(vector, 'hex');
  return transformOnce(name, keyOfHeader(passphrase, salt, getCipherInfo(name).keyLength), salt, data, false);
}

const PEM_READERS = {
  'PUBLIC KEY': readers.spki,
  'RSA PUBLIC KEY': readers.pkcs1Public,
  CERTIFICATE: readers.certificate,
  'X509 CERTIFICATE': readers.certificate,
  'TRUSTED CERTIFICATE': readers.certificate,
  'PRIVATE KEY': readers.pkcs8,
  'ENCRYPTED PRIVATE KEY': readers.pkcs8,
  'RSA PRIVATE KEY': readers.pkcs1,
  'EC PRIVATE KEY': (bytes) => readers.sec1(bytes),
};

export function pemBlocks(text) {
  return [...text.matchAll(PEM)].map(([, label, content]) => {
    const [, headers = '', body] = /^\s*((?:[\w-]+: .*\r?\n)+\r?\n)?([\s\S]*)$/.exec(content);
    return { label, headers, bytes: Buffer.from(body, 'base64') };
  });
}

export function readPem(text, passphrase, isPrivate) {
  const block = pemBlocks(text).find(({ label }) => label in PEM_READERS && (!isPrivate || label.endsWith('PRIVATE KEY')));
  if (!block) throw unsupported();
  const bytes = /ENCRYPTED/.test(block.headers) ? decryptPem(block.headers, block.bytes, passphrase) : block.bytes;
  return PEM_READERS[block.label](bytes, passphrase);
}

export function readDer(bytes, type, passphrase, isPrivate) {
  if (type === 'pkcs1') return read(bytes).children.length === 2 ? readers.pkcs1Public(bytes) : readers.pkcs1(bytes);
  if (type === 'spki' && isPrivate) throw unsupported();
  return readers[type](bytes, type === 'pkcs8' ? passphrase : undefined);
}

const decoded = (jwk, name) => {
  if (typeof jwk[name] !== 'string') throw invalidJwk();
  return Buffer.from(jwk[name], 'base64url');
};

export function readJwk(jwk, isPrivate) {
  const wantsPrivate = isPrivate || jwk.d !== undefined;
  if (jwk.kty === 'RSA') return { kind: 'rsa', type: 'rsa', ...Object.fromEntries(RSA_PARTS.slice(0, wantsPrivate ? undefined : 2).map((name) => [name, withoutZeros(decoded(jwk, name))])) };
  if (jwk.kty === 'EC') {
    const curve = CURVES.find((each) => each.jwk === jwk.crv);
    if (!curve) throw failure(TypeError, 'ERR_CRYPTO_INVALID_CURVE', 'Invalid JWK EC key');
    if (wantsPrivate) return ecPrivate(curve, decoded(jwk, 'd'));
    return ecPublic(curve, Buffer.concat([Buffer.from([4]), padded(decoded(jwk, 'x'), curve.size), padded(decoded(jwk, 'y'), curve.size)]));
  }
  const type = jwk.kty === 'OKP' && Object.keys(OCTET_KEYS).find((each) => OCTET_KEYS[each].jwk === jwk.crv);
  if (!type) throw invalidJwk(`Unsupported JWK Key Type.`);
  return wantsPrivate ? octetPrivate(type, decoded(jwk, 'd')) : octetPublic(type, decoded(jwk, 'x'));
}

export function writeJwk({ kind, type, curve, point, x, d, ...key }, isPrivate) {
  const secret = isPrivate && d ? { d: d.toString('base64url') } : {};
  if (kind === 'rsa') {
    if (type !== 'rsa') throw failure(Error, 'ERR_CRYPTO_JWK_UNSUPPORTED_KEY_TYPE', 'Unsupported JWK Key Type.');
    const others = RSA_PARTS.filter((name) => name in key && (isPrivate || name === 'n' || name === 'e'));
    return { kty: 'RSA', ...Object.fromEntries(others.map((name) => [name, key[name].toString('base64url')])), ...secret };
  }
  if (kind !== 'ec') return { crv: OCTET_KEYS[kind].jwk, x: x.toString('base64url'), kty: 'OKP', ...secret };
  if (!curve.jwk) throw failure(Error, 'ERR_CRYPTO_JWK_UNSUPPORTED_CURVE', `Unsupported JWK EC curve: ${curve.name}.`);
  return { crv: curve.jwk, x: point.subarray(1, 1 + curve.size).toString('base64url'), y: point.subarray(1 + curve.size).toString('base64url'), kty: 'EC', ...secret };
}

const algorithmFor = ({ kind, type, curve }) => {
  if (kind === 'rsa') return type === 'rsa' ? sequence(object(RSA), nothing) : sequence(object(RSA_PSS));
  return kind === 'ec' ? sequence(object(EC), object(curve.oid)) : sequence(object(OCTET_KEYS[kind].oid));
};
const sec1 = ({ curve, d, point }, hasCurve) => sequence(integer(1), octets(d), ...(hasCurve ? [write(explicit(0), object(curve.oid))] : []), write(explicit(1), bitString(point)));
const pkcs1Private = (key) => sequence(integer(0), ...RSA_PARTS.map((name) => integer(key[name])));

const writers = {
  spki: (key) => sequence(algorithmFor(key), bitString(key.kind === 'rsa' ? writers.pkcs1Public(key) : key.point ?? key.x)),
  pkcs1Public: ({ n, e }) => sequence(integer(n), integer(e)),
  pkcs1: pkcs1Private,
  sec1: (key) => sec1(key, true),
  pkcs8: (key) => sequence(integer(0), algorithmFor(key), octets({ rsa: pkcs1Private, ec: (each) => sec1(each, false) }[key.kind]?.(key) ?? octets(key.d))),
};
const FAMILIES = { pkcs1: 'rsa', sec1: 'ec' };
const LABELS = { spki: 'PUBLIC KEY', pkcs1Public: 'RSA PUBLIC KEY', pkcs1: 'RSA PRIVATE KEY', sec1: 'EC PRIVATE KEY', pkcs8: 'PRIVATE KEY' };

export const pem = (label, bytes, headers = '') => `-----BEGIN ${label}-----\n${headers}${bytes.toString('base64').replace(/.{1,64}/g, '$&\n')}-----END ${label}-----\n`;

function encryptedPem(label, bytes, name, passphrase) {
  const { keyLength, ivLength } = getCipherInfo(name);
  const vector = Buffer.from(crypto.getRandomValues(new Uint8Array(ivLength)));
  const data = transformOnce(name, keyOfHeader(passphrase, vector, keyLength), vector, bytes, true);
  return pem(label, data, `Proc-Type: 4,ENCRYPTED\nDEK-Info: ${name.toUpperCase()},${vector.toString('hex').toUpperCase()}\n\n`);
}

export function writeKey(key, { format, type, cipher, passphrase } = {}, isPrivate) {
  if (format === 'jwk') return writeJwk(key, isPrivate);
  if (!['pem', 'der'].includes(format)) throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', `The property 'options.format' is invalid. Received ${format}`);
  if (!(isPrivate ? ['pkcs8', 'pkcs1', 'sec1'] : ['spki', 'pkcs1']).includes(type)) throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', `The property 'options.type' is invalid. Received ${type}`);
  if (type in FAMILIES && FAMILIES[type] !== key.type) throw failure(Error, 'ERR_CRYPTO_INCOMPATIBLE_KEY_OPTIONS', `The selected key encoding ${type} can only be used for ${FAMILIES[type].toUpperCase()} keys.`);
  const name = isPrivate || type !== 'pkcs1' ? type : 'pkcs1Public';
  const bytes = writers[name](key);
  if (cipher === undefined || !isPrivate) return format === 'der' ? bytes : pem(LABELS[name], bytes);
  if (passphrase === undefined) throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', "The property 'options.passphrase' is invalid. Received undefined");
  if (type === 'pkcs8') {
    const encrypted = encryptPkcs8(bytes, cipher, passphrase);
    return format === 'der' ? encrypted : pem('ENCRYPTED PRIVATE KEY', encrypted);
  }
  if (format === 'der') throw failure(Error, 'ERR_CRYPTO_INCOMPATIBLE_KEY_OPTIONS', `The selected key encoding ${type} does not support encryption.`);
  return encryptedPem(LABELS[name], bytes, cipher, passphrase);
}

export { ecPrivate, ecPublic, octetPrivate, octetPublic };
