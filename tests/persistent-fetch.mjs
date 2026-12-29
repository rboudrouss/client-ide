import { createHash } from 'node:crypto';
import http from 'node:http';
import { fetchPersistently } from '../web/src/network/persistent-fetch.js';

const CONTENT = Buffer.from(Array.from({ length: 3_000_000 }, (_, i) => i % 251));
const HALF = 1_000_000;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

let requests = [];
let refusals = 0;
const server = http.createServer((request, response) => {
  requests.push(`${request.method} ${request.headers.range ?? ''}`.trim());
  const version = request.url === '/changing' ? `"${requests.length}"` : '"1"';
  if (request.url === '/busy' && refusals-- > 0) return response.writeHead(502).end();
  if (request.url === '/refused' && refusals-- > 0) return request.socket.destroy();
  const start = request.headers['if-range'] === version ? Number(/\d+/.exec(request.headers.range)) : 0;
  const rest = CONTENT.subarray(start);
  response.writeHead(start ? 206 : 200, { 'content-length': rest.length, etag: version });
  if (!['/cut', '/changing'].includes(request.url) || rest.length <= HALF) return response.end(rest);
  response.write(rest.subarray(0, HALF), () => setTimeout(() => request.socket.destroy(), 50));
});
await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });

let failures = 0;
async function test(path, refused, expected, options = { method: 'GET', headers: new Headers() }) {
  requests = [];
  refusals = refused;
  const outcome = await fetchPersistently(`http://127.0.0.1:${server.address().port}${path}`, options)
    .then(async (response) => (response.ok ? hash(await response.bytes()) === hash(CONTENT) : response.status))
    .catch(() => 'failed');
  const actual = JSON.stringify([outcome, ...requests]);
  const ok = actual === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${options.method} ${path}, refused ${refused} times`);
  if (!ok) console.log(actual);
}

await test('/', 0, [true, 'GET']);
await test('/busy', 1, [true, 'GET', 'GET']);
await test('/busy', 9, [502, 'GET', 'GET', 'GET', 'GET']);
await test('/refused', 2, [true, 'GET', 'GET', 'GET']);
await test('/refused', 1, ['failed', 'POST'], { method: 'POST', body: 'a' });
await test('/cut', 0, [true, 'GET', 'GET bytes=1000000-', 'GET bytes=2000000-']);
await test('/changing', 0, ['failed', 'GET', 'GET bytes=1000000-']);
server.close();
process.exit(failures ? 1 : 0);
