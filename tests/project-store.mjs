import { createServer } from 'node:http';
import { join } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const [out] = process.argv.slice(2);
const { outputFiles: [{ text }] } = await build({ entryPoints: [join(import.meta.dirname, 'project-store-worker.js')], bundle: true, write: false, format: 'esm', target: 'esnext', alias: { 'unkernel/web': join(out, 'unkernel/package/dist/web.mjs') }, logLevel: 'error' });
const server = createServer(({ url }, response) => {
  response.setHeader('Content-Type', url === '/worker.js' ? 'text/javascript' : 'text/html');
  response.end(url === '/worker.js' ? text : '<!doctype html>');
}).listen(0);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.exposeFunction('report', ({ name, error }) => {
  console.log(error ? 'FAIL' : name.startsWith(' ') ? '    ' : 'ok  ', name, error ?? '');
  if (error) process.exitCode = 1;
});
await page.goto(`http://localhost:${server.address().port}/`);
await page.evaluate(() => new Promise((resolve, reject) => {
  const worker = new Worker('/worker.js', { type: 'module' });
  worker.onmessage = ({ data }) => (data.isFinished ? resolve() : window.report(data));
  worker.onerror = ({ message }) => reject(new Error(message));
}));
await browser.close();
server.close();
