import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const WASM = /^client-ide-node\/(.+?)\?/;
const REQUEST = `globalThis.XMLHttpRequest = class {
  open(method, url) { this.url = String(url); }
  send() { this.response = Uint8Array.from(Buffer.from(this.url.split(',')[1], 'base64')).buffer; }
};`;

export async function bundle(out, source) {
  const directory = await mkdtemp(join(tmpdir(), 'bundle-'));
  const compiled = {
    name: 'compiled',
    setup(bundler) {
      bundler.onResolve({ filter: WASM }, ({ path }) => ({ path: join(out, 'node', WASM.exec(path)[1]), namespace: 'compiled' }));
      bundler.onLoad({ filter: /./, namespace: 'compiled' }, async ({ path }) => ({ contents: await readFile(path), loader: 'dataurl' }));
      bundler.onResolve({ filter: /\?worker/ }, ({ path }) => ({ path, namespace: 'worker' }));
      bundler.onLoad({ filter: /./, namespace: 'worker' }, () => ({ contents: 'export default ""' }));
    },
  };
  const outfile = join(directory, 'bundle.mjs');
  await build({ stdin: { contents: source, resolveDir: join(import.meta.dirname, '../web/src/node') }, bundle: true, format: 'esm', platform: 'browser', outfile, plugins: [compiled], banner: { js: REQUEST }, logLevel: 'error' });
  return { directory, address: String(pathToFileURL(outfile)), remove: () => rm(directory, { recursive: true }) };
}
