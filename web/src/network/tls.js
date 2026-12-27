import { ByteReader, concatenate, readUint16, uint16, uint24 } from './bytes.js';
import { sign } from './certificates.js';

const RECORD = { changeCipherSpec: 20, alert: 21, handshake: 22, application: 23 };
const HANDSHAKE = { clientHello: 1, serverHello: 2, encryptedExtensions: 8, certificate: 11, certificateVerify: 15, finished: 20, keyUpdate: 24 };
const EXTENSION = { serverName: 0, protocols: 16, supportedVersions: 43, keyShare: 51 };
const TLS_1_3 = 0x0304;
const LEGACY_VERSION = [3, 3];
const AES_128_GCM_SHA256 = 0x1301;
const GROUPS = new Map([
  [0x001d, { algorithm: { name: 'X25519' }, bits: 256 }],
  [0x0017, { algorithm: { name: 'ECDH', namedCurve: 'P-256' }, bits: 256 }],
  [0x0018, { algorithm: { name: 'ECDH', namedCurve: 'P-384' }, bits: 384 }],
]);
const ECDSA_P256_SHA256 = 0x0403;
const CLOSE_NOTIFY = [1, 0];
const HANDSHAKE_FAILURE = [2, 40];
const MAX_PLAINTEXT = 16_384;
const HASH_SIZE = 32;
const EMPTY = new Uint8Array(0);

const encode = (text) => new TextEncoder().encode(text);
const sha256 = async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', data));

async function hmac(key, data) {
  const imported = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, data));
}

const extract = (salt, secret) => hmac(salt, secret);

async function expandLabel(secret, label, context, length) {
  const name = encode(`tls13 ${label}`);
  const info = concatenate(uint16(length), [name.length], name, [context.length], context, [1]);
  return (await hmac(secret, info)).subarray(0, length);
}

async function trafficKeys(secret) {
  const [key, iv] = await Promise.all([expandLabel(secret, 'key', EMPTY, 16), expandLabel(secret, 'iv', EMPTY, 12)]);
  let sequence = 0;
  return {
    secret,
    key: await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']),
    nonce() {
      const nonce = iv.slice();
      const view = new DataView(nonce.buffer);
      view.setUint32(4, view.getUint32(4) ^ Math.floor(sequence / 2 ** 32));
      view.setUint32(8, view.getUint32(8) ^ (sequence >>> 0));
      sequence++;
      return nonce;
    },
  };
}

const message = (type, ...parts) => {
  const body = concatenate(...parts);
  return concatenate([type], uint24(body.length), body);
};
const extensionBlock = (...extensions) => {
  const block = concatenate(...extensions.map(([type, body]) => concatenate(uint16(type), uint16(body.length), body)));
  return concatenate(uint16(block.length), block);
};

function parseClientHello(body) {
  const reader = new ByteReader(body);
  reader.take(2 + 32);
  const hello = { session: reader.vector(1), ciphers: new ByteReader(reader.vector(2)), protocols: [], shares: new Map(), versions: [] };
  hello.ciphers = Array.from({ length: hello.ciphers.remaining / 2 }, () => hello.ciphers.number(2));
  reader.vector(1);
  const extensions = new ByteReader(reader.vector(2));
  while (extensions.remaining) {
    const type = extensions.number(2);
    const content = new ByteReader(extensions.vector(2));
    if (type === EXTENSION.serverName) {
      const names = new ByteReader(content.vector(2));
      names.take(1);
      hello.host = new TextDecoder().decode(names.vector(2)).toLowerCase();
    } else if (type === EXTENSION.protocols) {
      const names = new ByteReader(content.vector(2));
      while (names.remaining) hello.protocols.push(new TextDecoder().decode(names.vector(1)));
    } else if (type === EXTENSION.supportedVersions) {
      const versions = new ByteReader(content.vector(1));
      while (versions.remaining) hello.versions.push(versions.number(2));
    } else if (type === EXTENSION.keyShare) {
      const shares = new ByteReader(content.vector(2));
      while (shares.remaining) hello.shares.set(shares.number(2), shares.vector(2));
    }
  }
  return hello;
}

export class TlsServer {
  #authority;
  #socket;
  #handler;
  #received = EMPTY;
  #handshake = EMPTY;
  #transcript = [];
  #reading = Promise.resolve();
  #writing = Promise.resolve();
  #readKeys;
  #writeKeys;
  #clientApplicationSecret;
  #clientFinished;
  #open = false;
  #closed = false;

  constructor(authority, socket, handler) {
    this.#authority = authority;
    this.#socket = socket;
    this.#handler = handler;
  }

  receive(data) {
    this.#reading = this.#reading.then(() => this.#receive(data)).catch((error) => this.#fail(error));
  }

  write(data) {
    for (let start = 0; start < data.length; start += MAX_PLAINTEXT) this.#send(RECORD.application, data.slice(start, start + MAX_PLAINTEXT));
    return this.#writing;
  }

  end() {
    this.#send(RECORD.alert, CLOSE_NOTIFY);
    this.#writing = this.#writing.then(() => this.#socket.end());
  }

  #fail(error) {
    if (this.#closed) return;
    this.#closed = true;
    this.#socket.write(concatenate([RECORD.alert], LEGACY_VERSION, uint16(2), HANDSHAKE_FAILURE));
    this.#socket.end();
    this.#handler.onError?.(error);
  }

  #send(type, content) {
    this.#writing = this.#writing.then(async () => {
      const keys = this.#writeKeys;
      const inner = concatenate(content, [type]);
      const header = concatenate([RECORD.application], LEGACY_VERSION, uint16(inner.length + 16));
      const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: keys.nonce(), additionalData: header }, keys.key, inner);
      this.#socket.write(concatenate(header, new Uint8Array(sealed)));
    }).catch((error) => this.#fail(error));
  }

  #sendHandshake(content) {
    this.#transcript.push(content);
    this.#send(RECORD.handshake, content);
  }

  async #receive(data) {
    this.#received = concatenate(this.#received, data);
    while (this.#received.length >= 5 && !this.#closed) {
      const length = readUint16(this.#received, 3);
      if (this.#received.length < 5 + length) return;
      const header = this.#received.slice(0, 5);
      const content = this.#received.slice(5, 5 + length);
      this.#received = this.#received.subarray(5 + length);
      await this.#receiveRecord(header, content);
    }
  }

  async #receiveRecord(header, content) {
    let [type] = header;
    if (type === RECORD.changeCipherSpec) return;
    if (type === RECORD.application) {
      const keys = this.#readKeys;
      const opened = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: keys.nonce(), additionalData: header }, keys.key, content));
      const end = opened.findLastIndex((byte) => byte !== 0);
      type = opened[end];
      content = opened.subarray(0, end);
    }
    if (type === RECORD.application) this.#handler.onData(content);
    else if (type === RECORD.alert) this.#handler.onEnd();
    else if (type === RECORD.handshake) await this.#receiveHandshake(content);
  }

  async #receiveHandshake(content) {
    this.#handshake = concatenate(this.#handshake, content);
    while (this.#handshake.length >= 4) {
      const length = (this.#handshake[1] << 16) | readUint16(this.#handshake, 2);
      if (this.#handshake.length < 4 + length) return;
      const whole = this.#handshake.slice(0, 4 + length);
      this.#handshake = this.#handshake.subarray(4 + length);
      const body = whole.subarray(4);
      if (whole[0] === HANDSHAKE.clientHello && !this.#transcript.length) await this.#answerHello(whole, body);
      else if (whole[0] === HANDSHAKE.finished && !this.#open) await this.#finish(body);
      else if (whole[0] === HANDSHAKE.keyUpdate && this.#open) this.#readKeys = await trafficKeys(await expandLabel(this.#readKeys.secret, 'traffic upd', EMPTY, HASH_SIZE));
      else throw new Error(`unexpected handshake message ${whole[0]}`);
    }
  }

  async #derive(secret, label) {
    return expandLabel(secret, label, await sha256(concatenate(...this.#transcript)), HASH_SIZE);
  }

  async #finishedBy(secret) {
    return hmac(await expandLabel(secret, 'finished', EMPTY, HASH_SIZE), await sha256(concatenate(...this.#transcript)));
  }

  async #answerHello(whole, body) {
    const hello = parseClientHello(body);
    const group = [...GROUPS.keys()].find((id) => hello.shares.has(id));
    if (!hello.host) throw new Error('no server name');
    if (!hello.versions.includes(TLS_1_3) || !hello.ciphers.includes(AES_128_GCM_SHA256) || !group) throw new Error(`${hello.host}: no common version, cipher or group`);
    const { algorithm, bits } = GROUPS.get(group);
    const keyPair = await crypto.subtle.generateKey(algorithm, true, ['deriveBits']);
    const peer = await crypto.subtle.importKey('raw', hello.shares.get(group), algorithm, false, []);
    const [shared, publicKey, certificate] = await Promise.all([
      crypto.subtle.deriveBits({ name: algorithm.name, public: peer }, keyPair.privateKey, bits),
      crypto.subtle.exportKey('raw', keyPair.publicKey),
      this.#authority.certificateFor(hello.host),
    ]);

    const serverHello = message(
      HANDSHAKE.serverHello, LEGACY_VERSION, crypto.getRandomValues(new Uint8Array(32)),
      [hello.session.length], hello.session, uint16(AES_128_GCM_SHA256), [0],
      extensionBlock(
        [EXTENSION.supportedVersions, uint16(TLS_1_3)],
        [EXTENSION.keyShare, concatenate(uint16(group), uint16(publicKey.byteLength), new Uint8Array(publicKey))],
      ),
    );
    this.#transcript.push(whole, serverHello);
    this.#socket.write(concatenate([RECORD.handshake], LEGACY_VERSION, uint16(serverHello.length), serverHello));
    this.#socket.write(new Uint8Array([RECORD.changeCipherSpec, ...LEGACY_VERSION, 0, 1, 1]));

    const noSecret = new Uint8Array(HASH_SIZE);
    const emptyHash = await sha256(EMPTY);
    const early = await extract(noSecret, noSecret);
    const handshake = await extract(await expandLabel(early, 'derived', emptyHash, HASH_SIZE), new Uint8Array(shared));
    const clientSecret = await this.#derive(handshake, 'c hs traffic');
    const serverSecret = await this.#derive(handshake, 's hs traffic');
    this.#readKeys = await trafficKeys(clientSecret);
    this.#writeKeys = await trafficKeys(serverSecret);

    const protocol = hello.protocols.includes('http/1.1') ? encode('http/1.1') : undefined;
    this.#sendHandshake(message(HANDSHAKE.encryptedExtensions, extensionBlock(
      ...(protocol ? [[EXTENSION.protocols, concatenate(uint16(protocol.length + 1), [protocol.length], protocol)]] : []),
    )));
    this.#sendHandshake(message(HANDSHAKE.certificate, [0], uint24(certificate.length + 5), uint24(certificate.length), certificate, uint16(0)));
    const signed = concatenate(new Uint8Array(64).fill(0x20), encode('TLS 1.3, server CertificateVerify'), [0], await sha256(concatenate(...this.#transcript)));
    const signature = await sign(this.#authority.serverKey, signed);
    this.#sendHandshake(message(HANDSHAKE.certificateVerify, uint16(ECDSA_P256_SHA256), uint16(signature.length), signature));
    this.#sendHandshake(message(HANDSHAKE.finished, await this.#finishedBy(serverSecret)));
    await this.#writing;

    const master = await extract(await expandLabel(handshake, 'derived', emptyHash, HASH_SIZE), noSecret);
    this.#clientApplicationSecret = await this.#derive(master, 'c ap traffic');
    this.#writeKeys = await trafficKeys(await this.#derive(master, 's ap traffic'));
    this.#clientFinished = await this.#finishedBy(clientSecret);
    this.#handler.onHost(hello.host);
  }

  async #finish(verification) {
    if (verification.some((byte, i) => byte !== this.#clientFinished[i])) throw new Error('wrong Finished message');
    this.#readKeys = await trafficKeys(this.#clientApplicationSecret);
    this.#open = true;
  }
}
