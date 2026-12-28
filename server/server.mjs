import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { serveLive } from './live.mjs';
import { createShares } from './shares.mjs';

const SHARES = '/api/shares';
const [directory, ...caddy] = process.argv.slice(2);
const serveShare = createShares(directory);

const server = createServer((request, response) => {
  if (!request.url.startsWith(SHARES)) return response.writeHead(404).end();
  request.url = request.url.slice(SHARES.length).replace(/^(?!\/)/, '/');
  return serveShare(request, response).catch((error) => {
    console.error(error);
    response.writeHead(500).end();
  });
});
serveLive(server);
server.listen(8081, '127.0.0.1');

const site = spawn(caddy[0], caddy.slice(1), { stdio: 'inherit' });
site.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => site.kill(signal));
