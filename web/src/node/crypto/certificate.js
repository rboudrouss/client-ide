import { Buffer } from '../buffer.js';
import { bytesOf, createHash } from '../hashes.js';
import { BIT_STRING, BOOLEAN, explicit, OCTET_STRING, read } from './der.js';
import { failure } from './errors.js';
import { pem, pemBlocks } from './key-formats.js';
import { createPublicKey, KeyObject } from './keys.js';
import { verify } from './signatures.js';

const NAMES = { '2.5.4.3': 'CN', '2.5.4.4': 'SN', '2.5.4.5': 'serialNumber', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.9': 'street', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.12': 'title', '2.5.4.42': 'GN', '1.2.840.113549.1.9.1': 'emailAddress', '0.9.2342.19200300.100.1.25': 'DC', '0.9.2342.19200300.100.1.1': 'UID' };
const SIGNATURES = { '1.2.840.113549.1.1.5': 'sha1', '1.2.840.113549.1.1.11': 'sha256', '1.2.840.113549.1.1.12': 'sha384', '1.2.840.113549.1.1.13': 'sha512', '1.2.840.10045.4.3.2': 'sha256', '1.2.840.10045.4.3.3': 'sha384', '1.2.840.10045.4.3.4': 'sha512', '1.3.101.112': null };
const [ALTERNATIVE_NAMES, CONSTRAINTS, EXTENDED_USAGE] = ['2.5.29.17', '2.5.29.19', '2.5.29.37'];
const ALTERNATIVES = {
  0x81: (value) => `email:${value.content.toString('latin1')}`,
  0x82: (value) => `DNS:${value.content.toString('latin1')}`,
  0x86: (value) => `URI:${value.content.toString('latin1')}`,
  0x87: (value) => `IP Address:${addressOf(value.content)}`,
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const UTC_TIME = 0x17;
const BMP_STRING = 0x1e;

const addressOf = (bytes) => (bytes.length === 4 ? bytes.join('.') : Array.from({ length: 8 }, (_, i) => bytes.readUInt16BE(i * 2).toString(16).toUpperCase()).join(':'));

function textOf({ tag, content }) {
  return tag === BMP_STRING ? Buffer.from(content).swap16().toString('utf16le') : content.toString();
}

const partsOf = (name) => name.children.flatMap((set) => set.children.map(({ children: [oid, value] }) => [NAMES[oid.oid] ?? oid.oid, textOf(value)]));

function legacyName(name) {
  const object = Object.create(null);
  for (const [key, value] of partsOf(name)) object[key] = key in object ? [object[key], value].flat() : value;
  return object;
}

function dateOf({ tag, content }) {
  const text = content.toString();
  const full = tag === UTC_TIME ? `${text.slice(0, 2) < '50' ? 20 : 19}${text}` : text;
  const [, year, month, ...others] = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(full).map(Number);
  return new Date(Date.UTC(year, month - 1, ...others));
}

const dateText = (date) => {
  const [hours, minutes, seconds] = [date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()].map((part) => String(part).padStart(2, '0'));
  return `${MONTHS[date.getUTCMonth()]} ${String(date.getUTCDate()).padStart(2)} ${hours}:${minutes}:${seconds} ${date.getUTCFullYear()} GMT`;
};

const matchesHost = (pattern, host) => {
  const [first, ...others] = pattern.toLowerCase().split('.');
  const [own, ...rest] = host.toLowerCase().replace(/\.$/, '').split('.');
  return others.join('.') === rest.join('.') && (first === own || (first === '*' && others.length > 1));
};

export class X509Certificate {
  #parts;
  #whole;
  #extensions;

  constructor(given) {
    const bytes = Buffer.from(bytesOf(given));
    const block = pemBlocks(bytes.toString('latin1')).find(({ label }) => label.endsWith('CERTIFICATE'));
    try {
      this.#whole = read(block?.bytes ?? bytes);
      const parts = this.#whole.children[0].children;
      const [serial, algorithm, issuer, validity, subject, key, ...others] = parts[0].tag === explicit(0) ? parts.slice(1) : parts;
      this.#parts = { serial, algorithm, issuer, validity, subject, key };
      const extensions = others.find(({ tag }) => tag === explicit(3))?.children[0].children ?? [];
      this.#extensions = new Map(extensions.map(({ children }) => [children[0].oid, read(children.find(({ tag }) => tag === OCTET_STRING).content)]));
    } catch {
      throw failure(Error, 'ERR_OSSL_PEM_NO_START_LINE', 'error:0480006C:PEM routines::no start line');
    }
  }

  get raw() {
    return Buffer.from(this.#whole.whole);
  }

  get subject() {
    return partsOf(this.#parts.subject).map((part) => part.join('=')).join('\n') || undefined;
  }

  get issuer() {
    return partsOf(this.#parts.issuer).map((part) => part.join('=')).join('\n') || undefined;
  }

  get validFromDate() {
    return dateOf(this.#parts.validity.children[0]);
  }

  get validToDate() {
    return dateOf(this.#parts.validity.children[1]);
  }

  get validFrom() {
    return dateText(this.validFromDate);
  }

  get validTo() {
    return dateText(this.validToDate);
  }

  get serialNumber() {
    return this.#parts.serial.number.toString('hex').toUpperCase();
  }

  get publicKey() {
    return createPublicKey({ key: this.#parts.key.whole, format: 'der', type: 'spki' });
  }

  get ca() {
    return this.#extensions.get(CONSTRAINTS)?.children.some(({ tag, content }) => tag === BOOLEAN && content[0] !== 0) ?? false;
  }

  get keyUsage() {
    return this.#extensions.get(EXTENDED_USAGE)?.children.map(({ oid }) => oid);
  }

  get subjectAltName() {
    return this.#extensions.get(ALTERNATIVE_NAMES)?.children.map((value) => ALTERNATIVES[value.tag]?.(value) ?? 'othername:<unsupported>').join(', ');
  }

  get infoAccess() {
    return undefined;
  }

  get fingerprint() {
    return this.#fingerprint('sha1');
  }

  get fingerprint256() {
    return this.#fingerprint('sha256');
  }

  get fingerprint512() {
    return this.#fingerprint('sha512');
  }

  #fingerprint(name) {
    return createHash(name).update(this.raw).digest('hex').toUpperCase().match(/../g).join(':');
  }

  #alternatives(kind) {
    return (this.subjectAltName ?? '').split(', ').filter((name) => name.startsWith(`${kind}:`)).map((name) => name.slice(kind.length + 1));
  }

  checkHost(host, { subject = 'default' } = {}) {
    const alternatives = this.#alternatives('DNS');
    const usesSubject = subject === 'always' || (subject === 'default' && !alternatives.length);
    return [...alternatives, ...(usesSubject ? [legacyName(this.#parts.subject).CN ?? []].flat() : [])].find((name) => matchesHost(name, host));
  }

  checkEmail(email) {
    const alternatives = this.#alternatives('email');
    const known = alternatives.length ? alternatives : [legacyName(this.#parts.subject).emailAddress].flat();
    return known.includes(email) ? email : undefined;
  }

  checkIP(address) {
    return this.#alternatives('IP Address').includes(address) ? address : undefined;
  }

  checkIssued(issuer) {
    return this.issuer === issuer.subject;
  }

  checkPrivateKey(key) {
    return createPublicKey(key).equals(this.publicKey);
  }

  verify(key) {
    if (!(key instanceof KeyObject)) throw failure(TypeError, 'ERR_INVALID_ARG_TYPE', 'The "publicKey" argument must be an instance of KeyObject.');
    const [content, , signature] = this.#whole.children;
    const name = SIGNATURES[this.#parts.algorithm.children[0].oid];
    if (name === undefined || signature.tag !== BIT_STRING) throw failure(Error, 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM', 'The signature of this certificate is of an unsupported kind');
    try {
      return verify(name, content.whole, key, signature.bits);
    } catch {
      return false;
    }
  }

  toString() {
    return pem('CERTIFICATE', this.raw);
  }

  toJSON() {
    return this.toString();
  }

  toLegacyObject() {
    const { subject, issuer } = this.#parts;
    const { raw, ca, subjectAltName: subjectaltname, fingerprint, fingerprint256, fingerprint512, serialNumber, validFrom, validTo } = this;
    return { subject: legacyName(subject), issuer: legacyName(issuer), subjectaltname, ca, valid_from: validFrom, valid_to: validTo, fingerprint, fingerprint256, fingerprint512, serialNumber, raw };
  }
}
