import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import reference from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const [out] = process.argv.slice(2);
const directory = await mkdtemp(join(tmpdir(), 'crypto-'));
const compiled = {
  name: 'compiled',
  setup(bundler) {
    bundler.onResolve({ filter: /^client-ide-node\// }, ({ path }) => ({ path: join(out, 'node', path.slice(16).split('?')[0]), namespace: 'compiled' }));
    bundler.onLoad({ filter: /./, namespace: 'compiled' }, async ({ path }) => ({ contents: await readFile(path), loader: 'dataurl' }));
  },
};
globalThis.XMLHttpRequest = class {
  open = (method, url) => { this.url = String(url); };

  send() {
    this.response = Uint8Array.from(Buffer.from(this.url.split(',')[1], 'base64')).buffer;
  }
};

let own;
try {
  const outfile = join(directory, 'crypto.mjs');
  await build({ entryPoints: [join(import.meta.dirname, '../web/src/node/crypto/index.js')], bundle: true, format: 'esm', platform: 'browser', outfile, plugins: [compiled], logLevel: 'error' });
  ({ default: own } = await import(pathToFileURL(outfile)));
} finally {
  if (!own) await rm(directory, { recursive: true });
}

let failed = 0;
async function test(name, run) {
  const start = performance.now();
  try {
    await run();
    console.log('ok  ', name, `(${Math.round(performance.now() - start)} ms)`);
  } catch (error) {
    failed++;
    console.log('FAIL', name, error.stack);
  }
}

const BOTH = [[own, reference], [reference, own]];
const DATA = Buffer.from('some data to protect, é ✓'.repeat(9));
const hex = (bytes) => Buffer.from(bytes).toString('hex');
const same = (run, message) => assert.deepEqual(plain(run(own)), plain(run(reference)), message);
const plain = (value) => (ArrayBuffer.isView(value) || value instanceof ArrayBuffer ? hex(value instanceof ArrayBuffer ? new Uint8Array(value) : value) : value);
function codeOf(run) {
  try {
    run();
    return undefined;
  } catch (error) {
    return error.code ?? error.message;
  }
}

const PEM = { publicKeyEncoding: { format: 'pem', type: 'spki' }, privateKeyEncoding: { format: 'pem', type: 'pkcs8' } };
const RSA = reference.generateKeyPairSync('rsa', { modulusLength: 2048, ...PEM });
const ODD_RSA = reference.generateKeyPairSync('rsa', { modulusLength: 1025, ...PEM });
const CURVES = ['prime256v1', 'secp384r1', 'secp521r1', 'secp256k1', 'secp224r1', 'brainpoolP256r1', 'brainpoolP384r1', 'brainpoolP512r1'];
const EC = Object.fromEntries(CURVES.map((namedCurve) => [namedCurve, reference.generateKeyPairSync('ec', { namedCurve, ...PEM })]));
const ED25519 = reference.generateKeyPairSync('ed25519', PEM);
const X25519 = [1, 2].map(() => reference.generateKeyPairSync('x25519', PEM));

await test('ciphers', () => {
  const names = own.getCiphers();
  assert.ok(names.length > 20);
  for (const name of names) {
    const info = own.getCipherInfo(name);
    assert.deepEqual(info, JSON.parse(JSON.stringify(reference.getCipherInfo(name))), name);
    const [key, vector] = [reference.randomBytes(info.keyLength), info.ivLength ? reference.randomBytes(info.ivLength) : null];
    const isAuthenticated = info.mode === 'gcm' || name === 'chacha20-poly1305';
    const options = isAuthenticated ? { authTagLength: 16 } : undefined;
    for (const size of [0, 1, 15, 16, 17, 200]) {
      const text = DATA.subarray(0, size);
      const results = [own, reference].map((crypto) => {
        const cipher = crypto.createCipheriv(name, key, vector, options);
        if (isAuthenticated) cipher.setAAD(Buffer.from('header'));
        const parts = [cipher.update(text.subarray(0, 5)), cipher.update(text.subarray(5)), cipher.final()];
        return [hex(Buffer.concat(parts)), isAuthenticated && hex(cipher.getAuthTag())];
      });
      assert.deepEqual(results[0], results[1], `${name} ${size}`);
      const decipher = own.createDecipheriv(name, key, vector, options);
      if (isAuthenticated) decipher.setAAD(Buffer.from('header')).setAuthTag(Buffer.from(results[1][1], 'hex'));
      const encrypted = Buffer.from(results[1][0], 'hex');
      const opened = Buffer.concat([decipher.update(encrypted.subarray(0, 7)), decipher.update(encrypted.subarray(7)), decipher.final()]);
      assert.equal(hex(opened), hex(text), `${name} ${size}`);
    }
  }
});

await test('ciphers: large data, streams, padding and mistakes', async () => {
  const [key, vector, large] = [Buffer.alloc(32, 1), Buffer.alloc(16, 2), reference.randomBytes(1_000_001)];
  same((crypto) => {
    const cipher = crypto.createCipheriv('aes-256-cbc', key, vector);
    return Buffer.concat([cipher.update(large), cipher.final()]);
  });
  const stream = own.createCipheriv('aes-256-ctr', key, vector);
  stream.write(DATA);
  stream.end();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  assert.equal(hex(Buffer.concat(chunks)), hex(reference.createCipheriv('aes-256-ctr', key, vector).update(DATA)));
  same((crypto) => crypto.createCipheriv('aes-256-cbc', key, vector).setAutoPadding(false).update(DATA.subarray(0, 32)));
  same((crypto) => crypto.createCipheriv('aes-256-cbc', crypto.createSecretKey(key), vector).update('été', 'utf8', 'hex'));
  const mistakes = [
    (crypto) => crypto.createCipheriv('nothing', key, vector),
    (crypto) => crypto.createCipheriv('aes-128-cbc', key, vector),
    (crypto) => crypto.createCipheriv('aes-256-cbc', key, Buffer.alloc(3)),
    (crypto) => crypto.createCipheriv('aes-256-cbc', key, null),
    (crypto) => {
      const decipher = crypto.createDecipheriv('aes-256-cbc', key, vector);
      decipher.update(Buffer.alloc(16));
      decipher.final();
    },
    (crypto) => {
      const decipher = crypto.createDecipheriv('aes-256-cbc', key, vector);
      decipher.update(Buffer.alloc(17));
      decipher.final();
    },
    (crypto) => {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, vector);
      decipher.setAuthTag(Buffer.alloc(16));
      decipher.update(DATA);
      decipher.final();
    },
    (crypto) => crypto.createDecipheriv('aes-256-gcm', key, vector).setAuthTag(Buffer.alloc(3)),
    (crypto) => {
      const cipher = crypto.createCipheriv('aes-256-cbc', key, vector);
      cipher.final();
      cipher.final();
    },
  ];
  for (const mistake of mistakes) assert.equal(codeOf(() => mistake(own)), codeOf(() => mistake(reference)), String(mistake));
});

await test('forms of keys', () => {
  const publicForms = { rsa: ['spki', 'pkcs1'], ec: ['spki'], ed25519: ['spki'], x25519: ['spki'] };
  const privateForms = { rsa: ['pkcs8', 'pkcs1'], ec: ['pkcs8', 'sec1'], ed25519: ['pkcs8'], x25519: ['pkcs8'] };
  for (const pair of [RSA, ODD_RSA, ...Object.values(EC), ED25519, X25519[0]]) {
    const { asymmetricKeyType: kind } = reference.createPublicKey(pair.publicKey);
    same((crypto) => crypto.createPublicKey(pair.publicKey).asymmetricKeyDetails);
    for (const format of ['pem', 'der']) {
      for (const type of publicForms[kind]) {
        same((crypto) => crypto.createPublicKey(pair.publicKey).export({ format, type }), `${kind} ${format} ${type}`);
        same((crypto) => crypto.createPublicKey(pair.privateKey).export({ format, type }), `${kind} ${format} ${type}`);
        const key = reference.createPublicKey(pair.publicKey).export({ format, type });
        same((crypto) => crypto.createPublicKey({ key, format, type }).export(PEM.publicKeyEncoding));
      }
      for (const type of privateForms[kind]) {
        same((crypto) => crypto.createPrivateKey(pair.privateKey).export({ format, type }), `${kind} ${format} ${type}`);
        const key = reference.createPrivateKey(pair.privateKey).export({ format, type });
        same((crypto) => crypto.createPrivateKey({ key, format, type }).export(PEM.privateKeyEncoding));
      }
    }
    if (pair === EC.secp224r1 || Object.entries(EC).some(([name, each]) => each === pair && name.startsWith('brainpool'))) {
      assert.equal(codeOf(() => own.createPublicKey(pair.publicKey).export({ format: 'jwk' })), codeOf(() => reference.createPublicKey(pair.publicKey).export({ format: 'jwk' })));
      continue;
    }
    same((crypto) => crypto.createPublicKey(pair.publicKey).export({ format: 'jwk' }));
    same((crypto) => crypto.createPrivateKey(pair.privateKey).export({ format: 'jwk' }));
    const key = reference.createPrivateKey(pair.privateKey).export({ format: 'jwk' });
    same((crypto) => crypto.createPrivateKey({ key, format: 'jwk' }).export(PEM.privateKeyEncoding));
    assert.ok(own.createPrivateKey(pair.privateKey).equals(own.createPrivateKey({ key, format: 'jwk' })));
  }
});

await test('encrypted keys', () => {
  for (const [key, types] of [[RSA.privateKey, ['pkcs8', 'pkcs1']], [EC.prime256v1.privateKey, ['pkcs8', 'sec1']], [ED25519.privateKey, ['pkcs8']]]) {
    for (const type of types) {
      for (const cipher of ['aes-128-cbc', 'aes-256-cbc', 'des-ede3-cbc']) {
        for (const [writer, reader] of BOTH) {
          const locked = writer.createPrivateKey(key).export({ format: 'pem', type, cipher, passphrase: 'secret' });
          assert.equal(reader.createPrivateKey({ key: locked, passphrase: 'secret' }).export(PEM.privateKeyEncoding), key, `${type} ${cipher}`);
          assert.equal(codeOf(() => own.createPrivateKey(locked)), 'ERR_MISSING_PASSPHRASE');
          assert.ok(codeOf(() => own.createPrivateKey({ key: locked, passphrase: 'wrong' })));
        }
      }
    }
  }
  const scrypt = execFileSync('openssl', ['pkcs8', '-topk8', '-scrypt', '-passout', 'pass:secret'], { input: RSA.privateKey });
  assert.equal(own.createPrivateKey({ key: scrypt, passphrase: 'secret' }).export(PEM.privateKeyEncoding), RSA.privateKey);
});

await test('mistakes about keys', () => {
  const mistakes = [
    (crypto) => crypto.createPrivateKey('nothing'),
    (crypto) => crypto.createPrivateKey(RSA.publicKey),
    (crypto) => crypto.createPublicKey(''),
    (crypto) => crypto.createPublicKey(undefined),
    (crypto) => crypto.createPublicKey(crypto.createSecretKey(DATA)),
    (crypto) => crypto.createPublicKey(crypto.createPublicKey(RSA.publicKey)),
    (crypto) => crypto.createPrivateKey(RSA.privateKey).export({ format: 'pem', type: 'sec1' }),
    (crypto) => crypto.createPrivateKey(RSA.privateKey).export({ format: 'pem', type: 'spki' }),
    (crypto) => crypto.createSign('sha256').update('').sign(crypto.createPublicKey(RSA.publicKey)),
    (crypto) => crypto.createSign('sha256').update('').sign(),
    (crypto) => crypto.createSign('nothing'),
    (crypto) => crypto.createPrivateKey({ key: { kty: 'RSA' }, format: 'jwk' }),
    (crypto) => crypto.generateKeyPairSync('nothing'),
    (crypto) => crypto.generateKeyPairSync('ec', { namedCurve: 'nothing' }),
    (crypto) => crypto.createECDH('nothing'),
    (crypto) => crypto.createECDH('prime256v1').getPublicKey(),
  ];
  for (const mistake of mistakes) assert.equal(codeOf(() => mistake(own)), codeOf(() => mistake(reference)), String(mistake));
});

await test('signatures', () => {
  const { constants } = reference;
  const cases = [
    ...['sha1', 'sha256', 'SHA384', 'RSA-SHA512', 'sha3-256', 'md5'].map((name) => [RSA, name, {}]),
    ...[undefined, -1, -2, 0, 20].map((saltLength) => [RSA, 'sha256', { padding: constants.RSA_PKCS1_PSS_PADDING, ...(saltLength !== undefined && { saltLength }) }]),
    [ODD_RSA, 'sha256', { padding: constants.RSA_PKCS1_PSS_PADDING }],
    [ODD_RSA, 'sha256', {}],
    ...Object.values(EC).flatMap((pair) => [[pair, 'sha256', {}], [pair, 'sha512', { dsaEncoding: 'ieee-p1363' }]]),
  ];
  for (const [pair, name, options] of cases) {
    for (const [signer, verifier] of BOTH) {
      const about = `${pair.publicKey.length} ${name} ${JSON.stringify(options)} ${signer === own}`;
      const signature = signer.createSign(name).update(DATA).sign({ key: pair.privateKey, ...options });
      assert.equal(verifier.createVerify(name).update(DATA).verify({ key: pair.publicKey, ...options }, signature), true, about);
      assert.equal(verifier.createVerify(name).update('other').verify({ key: pair.publicKey, ...options }, signature), false, about);
      assert.equal(verifier.verify(name, DATA, { key: pair.publicKey, ...options }, signer.sign(name, DATA, { key: pair.privateKey, ...options })), true, about);
      const spoilt = Buffer.from(signature);
      spoilt[spoilt.length >> 1] ^= 1;
      assert.equal(verifier.verify(name, DATA, { key: pair.publicKey, ...options }, spoilt), false, about);
      assert.equal(own.verify(name, DATA, { key: pair.publicKey, ...options }, signature.subarray(1)), false, about);
    }
  }
  same((crypto) => crypto.sign(null, DATA, ED25519.privateKey));
  for (const [signer, verifier] of BOTH) assert.equal(verifier.verify(null, DATA, ED25519.publicKey, signer.sign(null, DATA, ED25519.privateKey)), true);
  assert.equal(own.verify(null, DATA, ED25519.publicKey, Buffer.alloc(64)), false);
});

await test('encryption', () => {
  const { constants } = reference;
  const message = DATA.subarray(0, 60);
  for (const [writer, reader] of BOTH) {
    for (const options of [{}, { oaepHash: 'sha256' }, { oaepHash: 'sha512', oaepLabel: Buffer.from('label') }, { padding: constants.RSA_PKCS1_PADDING }]) {
      const encrypted = writer.publicEncrypt({ key: RSA.publicKey, ...options }, message);
      assert.equal(hex(reader.privateDecrypt({ key: RSA.privateKey, ...options }, encrypted)), hex(message), JSON.stringify(options));
    }
    assert.equal(hex(reader.publicDecrypt(RSA.publicKey, writer.privateEncrypt(RSA.privateKey, message))), hex(message));
    const whole = Buffer.concat([Buffer.alloc(1), reference.randomBytes(255)]);
    const raw = { padding: constants.RSA_NO_PADDING };
    assert.equal(hex(reader.privateDecrypt({ key: RSA.privateKey, ...raw }, writer.publicEncrypt({ key: RSA.publicKey, ...raw }, whole))), hex(whole));
  }
  const mistakes = [
    (crypto) => crypto.publicEncrypt(RSA.publicKey, Buffer.alloc(300)),
    (crypto) => crypto.privateDecrypt(RSA.privateKey, Buffer.alloc(256, 7)),
  ];
  for (const mistake of mistakes) assert.equal(codeOf(() => mistake(own)), codeOf(() => mistake(reference)), String(mistake));
});

await test('exchanges', () => {
  for (const name of CURVES) {
    const [first, second] = [own.createECDH(name), reference.createECDH(name)];
    first.generateKeys();
    second.generateKeys();
    assert.equal(hex(first.computeSecret(second.getPublicKey())), hex(second.computeSecret(first.getPublicKey())), name);
    if (name !== 'secp224r1') assert.equal(hex(first.computeSecret(second.getPublicKey(null, 'compressed'))), hex(second.computeSecret(first.getPublicKey(null, 'compressed'))), name);
    first.setPrivateKey(second.getPrivateKey());
    for (const format of ['compressed', 'uncompressed', 'hybrid']) {
      assert.equal(first.getPublicKey('hex', format), second.getPublicKey('hex', format));
      same(({ ECDH }) => ECDH.convertKey(second.getPublicKey(), name, undefined, 'base64', format));
    }
    const other = reference.generateKeyPairSync('ec', { namedCurve: name, ...PEM });
    same((crypto) => crypto.diffieHellman({ privateKey: crypto.createPrivateKey(EC[name].privateKey), publicKey: crypto.createPublicKey(other.publicKey) }));
  }
  same((crypto) => crypto.diffieHellman({ privateKey: crypto.createPrivateKey(X25519[0].privateKey), publicKey: crypto.createPublicKey(X25519[1].publicKey) }));
  for (const group of ['modp1', 'modp2', 'modp5', 'modp14', 'modp15', 'modp16', 'modp17', 'modp18']) same((crypto) => crypto.getDiffieHellman(group).getPrime('hex'));
  const [first, second] = [own, reference].map((crypto) => crypto.getDiffieHellman('modp14'));
  assert.equal(first.generateKeys().length, 256);
  second.generateKeys();
  assert.equal(first.computeSecret(second.getPublicKey(), null, 'hex'), second.computeSecret(first.getPublicKey(), null, 'hex'));
  const [third, fourth] = BOTH[0].map((crypto) => crypto.createDiffieHellman(first.getPrime('base64'), 'base64', 2));
  third.generateKeys();
  fourth.generateKeys();
  assert.equal(third.computeSecret(fourth.getPublicKey(), null, 'hex'), fourth.computeSecret(third.getPublicKey(), null, 'hex'));
});

await test('generated keys', async () => {
  const kinds = [['rsa', { modulusLength: 2048 }], ['rsa', { modulusLength: 1024, publicExponent: 3 }], ['rsa-pss', { modulusLength: 1024 }], ...CURVES.map((namedCurve) => ['ec', { namedCurve }]), ['ec', { namedCurve: 'P-256' }], ['ed25519'], ['x25519']];
  for (const [kind, options] of kinds) {
    const later = await new Promise((resolve, reject) => { own.generateKeyPair(kind, options, (error, publicKey, privateKey) => (error ? reject(error) : resolve({ publicKey, privateKey }))); });
    for (const pair of [own.generateKeyPairSync(kind, options), later]) {
      const [publicKey, privateKey] = [reference.createPublicKey(pair.publicKey.export(PEM.publicKeyEncoding)), reference.createPrivateKey(pair.privateKey.export(PEM.privateKeyEncoding))];
      assert.equal(publicKey.asymmetricKeyType, kind);
      assert.ok(reference.createPublicKey(privateKey).equals(publicKey), kind);
      if (options?.modulusLength) assert.equal(publicKey.asymmetricKeyDetails.modulusLength, options.modulusLength);
      if (kind !== 'x25519') assert.ok(reference.verify(kind === 'ed25519' ? null : 'sha256', DATA, publicKey, own.sign(kind === 'ed25519' ? null : 'sha256', DATA, pair.privateKey)), kind);
    }
  }
  const encoded = own.generateKeyPairSync('ec', { namedCurve: 'secp256k1', ...PEM });
  assert.match(encoded.publicKey, /BEGIN PUBLIC KEY/);
  assert.equal(own.generateKeySync('aes', { length: 256 }).symmetricKeySize, 32);
});

await test('primes and random numbers', async () => {
  for (const options of [{}, { bigint: true }, { bigint: true, safe: true }, { bigint: true, add: 24n, rem: 11n }]) {
    const prime = own.generatePrimeSync(64, options);
    assert.ok(reference.checkPrimeSync(prime));
    const number = typeof prime === 'bigint' ? prime : BigInt(`0x${hex(prime)}`);
    assert.equal(number.toString(2).length, 64);
    if (options.add) assert.equal(number % 24n, 11n);
  }
  for (const number of [2n, 3n, 4n, 97n, 561n, 2n ** 61n - 1n, 2n ** 67n - 1n]) same((crypto) => crypto.checkPrimeSync(number), String(number));
  const drawn = Array.from({ length: 300 }, () => own.randomInt(3, 6));
  assert.deepEqual([...new Set(drawn)].sort(), [3, 4, 5]);
  assert.ok(own.randomInt(2 ** 47) < 2 ** 47);
  assert.equal((await new Promise((resolve) => { own.randomBytes(200_000, (_, bytes) => resolve(bytes)); })).length, 200_000);
  assert.equal(hex(own.randomFillSync(new Uint8Array(4), 4)), '00000000');
  assert.match(own.randomUUIDv7(), /^0[0-9a-f]{7}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const mistakes = [(crypto) => crypto.randomBytes(-1), (crypto) => crypto.randomBytes('4'), (crypto) => crypto.randomInt(4, 4)];
  for (const mistake of mistakes) assert.equal(codeOf(() => mistake(own)), codeOf(() => mistake(reference)), String(mistake));
});

await test('digests with keys, Argon2 and comparisons', () => {
  same((crypto) => crypto.createHmac('sha256', crypto.createSecretKey(DATA)).update('x').digest('hex'));
  same((crypto) => crypto.hkdfSync('sha256', crypto.createSecretKey(DATA), 'salt', 'info', 40));
  for (const algorithm of ['argon2d', 'argon2i', 'argon2id']) same((crypto) => crypto.argon2Sync(algorithm, { message: 'password', nonce: Buffer.alloc(16, 3), parallelism: 2, tagLength: 32, memory: 256, passes: 3 }), algorithm);
  same((crypto) => crypto.timingSafeEqual(Buffer.from('ab'), Buffer.from('ab')));
  same((crypto) => crypto.timingSafeEqual(Buffer.from('ab'), Buffer.from('ac')));
  assert.equal(codeOf(() => own.timingSafeEqual(DATA, Buffer.alloc(1))), 'ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH');
});

await test('certificates', async () => {
  const [key, certificate, bare] = ['key.pem', 'certificate.pem', 'bare.pem'].map((name) => join(directory, name));
  await writeFile(key, RSA.privateKey);
  const subject = '/C=FR/O=Some Company/CN=example.org/emailAddress=someone@example.org';
  execFileSync('openssl', ['req', '-x509', '-key', key, '-subj', subject, '-days', '30', '-addext', 'subjectAltName=DNS:*.example.org,IP:127.0.0.1,IP:::1,email:a@example.org,URI:https://example.org/', '-addext', 'extendedKeyUsage=serverAuth', '-out', certificate], { stdio: 'ignore' });
  await writeFile(key, EC.prime256v1.privateKey);
  execFileSync('openssl', ['req', '-x509', '-key', key, '-subj', '/CN=localhost', '-out', bare], { stdio: 'ignore' });
  for (const [path, pair] of [[certificate, RSA], [bare, EC.prime256v1]]) {
    const text = await readFile(path);
    for (const name of ['subject', 'issuer', 'subjectAltName', 'validFrom', 'validTo', 'serialNumber', 'fingerprint', 'fingerprint256', 'fingerprint512', 'ca', 'keyUsage', 'infoAccess', 'raw']) same(({ X509Certificate }) => new X509Certificate(text)[name], name);
    same(({ X509Certificate }) => new X509Certificate(text).toString());
    same(({ X509Certificate }) => new X509Certificate(text).publicKey.export(PEM.publicKeyEncoding));
    same(({ X509Certificate }) => new X509Certificate(text).validToDate.getTime());
    for (const host of ['example.org', 'www.example.org', 'a.b.example.org', 'localhost']) same(({ X509Certificate }) => new X509Certificate(text).checkHost(host), host);
    for (const address of ['127.0.0.1', '10.0.0.1']) same(({ X509Certificate }) => new X509Certificate(text).checkIP(address), address);
    for (const email of ['a@example.org', 'someone@example.org', 'b@example.org']) same(({ X509Certificate }) => new X509Certificate(text).checkEmail(email), email);
    for (const { publicKey, privateKey } of [pair, EC.secp384r1]) {
      same((crypto) => new crypto.X509Certificate(text).verify(crypto.createPublicKey(publicKey)));
      same((crypto) => new crypto.X509Certificate(text).checkPrivateKey(crypto.createPrivateKey(privateKey)));
    }
    same((crypto) => crypto.createPublicKey(text).export(PEM.publicKeyEncoding));
  }
});

await rm(directory, { recursive: true });
const lacking = Object.keys(reference).filter((name) => !(name in own));
console.log('lacking:', lacking.join(' '));
if (failed) process.exitCode = 1;
