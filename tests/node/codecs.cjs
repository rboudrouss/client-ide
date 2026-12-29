const crypto = require('node:crypto');
const { once } = require('node:events');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');
const zlib = require('node:zlib');

const data = Buffer.from(Array.from({ length: 700_000 }, (_, i) => ((i * i) >> 7) ^ (i % 251)));
const sizes = [0, 1, 55, 56, 111, 112, 128, 4096, 262_144, 262_145, 700_000];
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('base64url');
const refused = (run) => {
  try {
    return run();
  } catch ({ code, errno, message }) {
    return [code, errno, message];
  }
};

const algorithms = ['md5', 'sha1', 'sha224', 'SHA256', 'sha384', 'sha512', 'RSA-SHA256', 'ripemd160', 'sha3-256', 'sha3-512'];
for (const name of algorithms) {
  console.log(name, digest(sizes.map((size) => crypto.createHash(name).update(data.subarray(0, size)).digest('hex')).join()), crypto.createHmac(name, 'key').update(data).digest('base64'), crypto.createHmac(name, data.subarray(0, 300)).update('é').digest('hex'));
}
const hash = crypto.createHash('sha512').update('a');
const copy = hash.copy().update('b');
console.log(hash.digest('hex').slice(0, 20), copy.digest('hex').slice(0, 20), refused(() => hash.update('c')), refused(() => crypto.createHash('sha9')), crypto.hash('sha1', 'abc'));
console.log(crypto.pbkdf2Sync('secret', 'salt', 1000, 70, 'sha512').toString('hex'), crypto.scryptSync('secret', 'salt', 64).toString('hex'), crypto.scryptSync('é', data.subarray(0, 40), 33, { N: 1024, r: 4, p: 3 }).toString('hex'));
console.log(Buffer.from(crypto.hkdfSync('sha256', 'key', 'salt', 'info', 100)).toString('hex'), refused(() => crypto.scryptSync('a', 'b', 8, { N: 1000 }))[0]);

const ways = [['deflateSync', 'inflateSync'], ['gzipSync', 'gunzipSync'], ['deflateRawSync', 'inflateRawSync'], ['gzipSync', 'unzipSync'], ['deflateSync', 'unzipSync']];
const settings = [{}, { level: 0 }, { level: 9, memLevel: 9 }, { windowBits: 9, chunkSize: 100_000 }, { strategy: zlib.constants.Z_HUFFMAN_ONLY }];
for (const [pack, unpack] of ways) {
  console.log(pack, unpack, settings.map((options) => sizes.every((size) => zlib[unpack](zlib[pack](data.subarray(0, size), options), options.windowBits && { windowBits: 15 }).equals(data.subarray(0, size)))).join());
}
const dictionary = data.subarray(0, 1000);
for (const [pack, unpack] of ways.slice(0, 3).filter(([name]) => name !== 'gzipSync')) console.log(zlib[unpack](zlib[pack](data.subarray(0, 3000), { dictionary }), { dictionary }).equals(data.subarray(0, 3000)));
const packed = zlib.gzipSync('one');
console.log(zlib.gunzipSync(Buffer.concat([packed, zlib.gzipSync('two'), Buffer.alloc(9)])).toString());
console.log(refused(() => zlib.gunzipSync(packed.subarray(0, -9))), refused(() => zlib.inflateSync(Buffer.from('nothing'))), refused(() => zlib.inflateSync(zlib.deflateSync('a', { dictionary }))));

(async () => {
  const given = [];
  for await (const chunk of process.stdin) given.push(chunk);
  console.log(digest(zlib.gunzipSync(Buffer.from(Buffer.concat(given).toString(), 'base64'))));
  const parts = [];
  await pipeline(Readable.from([data.subarray(0, 100_001), data.subarray(100_001)]), zlib.createGzip({ level: 3 }), zlib.createGunzip(), async function* collect(source) { for await (const part of source) parts.push(part); });
  console.log(digest(Buffer.concat(parts)));
  const streamed = crypto.createHash('sha1');
  streamed.end('streamed');
  await once(streamed, 'readable');
  console.log(streamed.read().toString('hex'));
  const deflate = zlib.createDeflate({ level: 1 });
  const inflated = [];
  deflate.pipe(zlib.createInflate()).on('data', (part) => inflated.push(part));
  deflate.write(data.subarray(0, 50_000));
  await new Promise((done) => deflate.params(9, zlib.constants.Z_DEFAULT_STRATEGY, done));
  deflate.end(data.subarray(50_000, 90_000));
  await once(deflate, 'end');
  await new Promise((done) => setTimeout(done, 20));
  console.log(digest(Buffer.concat(inflated)));
  crypto.scrypt('a', 'b', 16, { N: 16 }, (error, key) => crypto.pbkdf2('a', 'b', 2, 16, 'sha1', (_, other) => console.log(error, key.toString('hex'), other.toString('hex'))));
})();
