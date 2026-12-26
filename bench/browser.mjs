import { readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { fetchDistro } from 'unkernel';
import { ISOLATION, serveFile } from '../web/files.mjs';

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
const server = createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  const [, first, ...rest] = path.split('/');
  const [root, name] = first in ROOTS && first ? [ROOTS[first], rest.join('/')] : [ROOTS[''], path === '/' ? 'index.html' : path];
  const directory = join(root, name);
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) return serveFile(root, name, request, response);
  const files = readdirSync(directory)
    .map((name) => ({ name, stats: statSync(join(directory, name)) }))
    .filter(({ stats }) => stats.isFile())
    .map(({ name, stats }) => ({ name, mode: stats.mode & 0o777 }));
  response.writeHead(200, { ...ISOLATION, 'Content-Type': 'application/json' }).end(JSON.stringify(files));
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
