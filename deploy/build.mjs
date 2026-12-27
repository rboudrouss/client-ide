import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const [root, hostList, caddy] = process.argv.slice(2);
const COMPRESSIBLE = new Set(['.css', '.html', '.js', '.json', '.mjs', '.svg', '.ttf', '.wasm']);
const ENCODINGS = {
  '.br': (data) => promisify(brotliCompress)(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }),
  '.gz': (data) => promisify(gzip)(data, { level: 9 }),
};

const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && COMPRESSIBLE.has(extname(entry.name)));
await Promise.all(files.map(async ({ parentPath, name }) => {
  const path = join(parentPath, name), data = readFileSync(path);
  for (const [extension, compress] of Object.entries(ENCODINGS)) {
    const compressed = await compress(data);
    if (compressed.length < data.length) writeFileSync(path + extension, compressed);
  }
}));

const hosts = JSON.parse(readFileSync(hostList)).map((host) => host.replaceAll('.', '\\.'));
writeFileSync(caddy, `@proxied {
	header Sec-Fetch-Site same-origin
	path_regexp proxied ^/proxy/(${hosts.join('|')})/(.*)$
}
`);
