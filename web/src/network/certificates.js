import { concatenate } from './bytes.js';

const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGNATURE = { name: 'ECDSA', hash: 'SHA-256' };
const SEQUENCE = 0x30;
const OID = {
  ecdsaWithSha256: [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02],
  commonName: [0x55, 0x04, 0x03],
  subjectKeyIdentifier: [0x55, 0x1d, 0x0e],
  keyUsage: [0x55, 0x1d, 0x0f],
  subjectAltName: [0x55, 0x1d, 0x11],
  basicConstraints: [0x55, 0x1d, 0x13],
  authorityKeyIdentifier: [0x55, 0x1d, 0x23],
  extendedKeyUsage: [0x55, 0x1d, 0x25],
  serverAuth: [0x2b, 0x06, 0x01, 0x05, 0x05, 0x07, 0x03, 0x01],
};
const AUTHORITY_NAME = 'client-ide in this browser';
const VALID_FROM = '20200101000000Z';
const AUTHORITY_VALID_UNTIL = '21000101000000Z';
const DAY = 86_400_000;

const encode = (text) => new TextEncoder().encode(text);

function der(tag, ...contents) {
  const body = concatenate(...contents.map((content) => (content instanceof Uint8Array ? content : new Uint8Array(content))));
  const { length } = body;
  if (length < 0x80) return concatenate([tag, length], body);
  return length < 0x100 ? concatenate([tag, 0x81, length], body) : concatenate([tag, 0x82, length >> 8, length & 0xff], body);
}

const sequence = (...contents) => der(SEQUENCE, ...contents);
const oid = (name) => der(0x06, OID[name]);
const bits = (bytes, unused = 0) => der(0x03, [unused], bytes);
const time = (text) => der(0x18, encode(text));
const name = (text) => sequence(der(0x31, sequence(oid('commonName'), der(0x0c, encode(text)))));
const extension = (type, value, critical = false) => sequence(oid(type), ...(critical ? [[0x01, 0x01, 0xff]] : []), der(0x04, value));

function integer(bytes) {
  const start = bytes.findIndex((byte) => byte !== 0);
  const significant = start < 0 ? new Uint8Array(1) : bytes.subarray(start);
  return der(0x02, significant[0] & 0x80 ? [0] : [], significant);
}

export async function sign(key, data) {
  const signature = new Uint8Array(await crypto.subtle.sign(SIGNATURE, key, data));
  return sequence(integer(signature.subarray(0, 32)), integer(signature.subarray(32)));
}

async function certificate({ issuer, issuerKey, subject, until, publicKey, extensions }) {
  const algorithm = sequence(oid('ecdsaWithSha256'));
  const serial = crypto.getRandomValues(new Uint8Array(16));
  serial[0] = (serial[0] & 0x3f) | 0x40;
  const body = sequence(
    der(0xa0, der(0x02, [2])),
    integer(serial),
    algorithm,
    name(issuer),
    sequence(time(VALID_FROM), time(until)),
    name(subject),
    new Uint8Array(await crypto.subtle.exportKey('spki', publicKey)),
    der(0xa3, sequence(...extensions)),
  );
  return sequence(body, algorithm, bits(await sign(issuerKey, body)));
}

const identifier = async (key) => new Uint8Array(await crypto.subtle.digest('SHA-1', await crypto.subtle.exportKey('raw', key)));
const generate = () => crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);

function pem(certificate) {
  const lines = btoa(String.fromCharCode(...certificate)).match(/.{1,64}/g);
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`;
}

export async function createAuthority() {
  const [authority, server] = await Promise.all([generate(), generate()]);
  const authorityId = await identifier(authority.publicKey);
  const issue = (options) => certificate({ issuer: AUTHORITY_NAME, issuerKey: authority.privateKey, ...options });
  const root = await issue({
    subject: AUTHORITY_NAME,
    until: AUTHORITY_VALID_UNTIL,
    publicKey: authority.publicKey,
    extensions: [
      extension('basicConstraints', sequence([0x01, 0x01, 0xff]), true),
      extension('keyUsage', bits([0x06], 1), true),
      extension('subjectKeyIdentifier', der(0x04, authorityId)),
    ],
  });
  const issued = new Map();

  const issueFor = async (host) => issue({
    subject: host.slice(0, 64),
    until: `${new Date(Date.now() + 90 * DAY).toISOString().replace(/\.\d+|[-:T]/g, '')}`,
    publicKey: server.publicKey,
    extensions: [
      extension('subjectAltName', sequence(der(0x82, encode(host)))),
      extension('basicConstraints', sequence(), true),
      extension('keyUsage', bits([0x80], 7), true),
      extension('extendedKeyUsage', sequence(oid('serverAuth'))),
      extension('subjectKeyIdentifier', der(0x04, await identifier(server.publicKey))),
      extension('authorityKeyIdentifier', sequence(der(0x80, authorityId))),
    ],
  });

  return {
    pem: pem(root),
    serverKey: server.privateKey,
    certificateFor(host) {
      if (!issued.has(host)) issued.set(host, issueFor(host));
      return issued.get(host);
    },
  };
}
