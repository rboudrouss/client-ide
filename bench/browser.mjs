import { createReadStream, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { fetchDistro } from 'unkernel';

const [out, sources] = process.argv.slice(2);
const ROOTS = {
  unkernel: join(import.meta.dirname, '../node_modules/unkernel/dist'),
  distro: dirname(await fetchDistro('alpine')),
  host: join(out, 'unkernel/web'),
  'opt-bin': join(out, 'bin'),
  'opt-unkernel': join(out, 'unkernel'),
  'apk-cache': join(out, '../apk-cache'),
  bench: import.meta.dirname,
  lua: join(sources, 'lua/src'),
  sqlite: join(sources, 'sqlite'),
  '': join(import.meta.dirname, 'browser'),
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm' };

const server = createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  const [, first, ...rest] = path.split('/');
  const file = first in ROOTS && first ? join(ROOTS[first], ...rest) : join(ROOTS[''], path === '/' ? 'index.html' : path);
  const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Accept-Ranges': 'bytes' };
  const stats = statSync(file, { throwIfNoEntry: false });
  if (!stats) return response.writeHead(404, headers).end();
  if (stats.isDirectory()) {
    const files = readdirSync(file)
      .map((name) => ({ name, stats: statSync(join(file, name)) }))
      .filter(({ stats }) => stats.isFile())
      .map(({ name, stats }) => ({ name, mode: stats.mode & 0o777 }));
    return response.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(files));
  }
  headers['Content-Type'] = TYPES[extname(file)] ?? 'application/octet-stream';
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
  if (!range) return createReadStream(file).pipe(response.writeHead(200, { ...headers, 'Content-Length': stats.size }));
  const start = Number(range[1]);
  const end = range[2] ? Math.min(Number(range[2]), stats.size - 1) : stats.size - 1;
  response.writeHead(206, { ...headers, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${stats.size}` });
  createReadStream(file, { start, end }).pipe(response);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

const browser = await chromium.launch();
const page = await browser.newPage();
page.setDefaultTimeout(0);
page.on('console', (message) => console.log(message.text()));
page.on('pageerror', (error) => console.error(error));
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction(() => window.bench);
await page.evaluate(() => window.bench());
await browser.close();
server.close();
