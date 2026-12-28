import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LARGEST = 10 * 2 ** 20;
const MOST_STORED = 2 * 2 ** 30;
const MOST_PER_HOUR = 60;
const LONGEST_DAYS = 365;
const NAME = /^([\w-]{10})\.(\d+)\.([0-9a-f]{64})$/;

const digest = (secret) => createHash('sha256').update(secret).digest('hex');
const clientOf = ({ headers, socket }) => headers['cf-connecting-ip'] ?? headers['x-forwarded-for']?.split(',')[0].trim() ?? socket.remoteAddress;

async function receive(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > LARGEST) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function createShares(directory) {
  mkdirSync(directory, { recursive: true });
  const shares = new Map();
  let stored = 0;
  const remember = (name, size) => {
    const [, id, expires, owner] = NAME.exec(name) ?? [];
    if (!id) return;
    shares.set(id, { path: join(directory, name), expires: Number(expires), owner, size });
    stored += size;
  };
  for (const name of readdirSync(directory)) remember(name, statSync(join(directory, name)).size);

  const remove = async (id) => {
    const { path, size } = shares.get(id);
    shares.delete(id);
    stored -= size;
    await rm(path, { force: true });
  };
  const removeExpired = () => Promise.all([...shares].filter(([, { expires }]) => expires < Date.now()).map(([id]) => remove(id)));
  setInterval(removeExpired, HOUR).unref();
  removeExpired();

  let recent = new Map();
  setInterval(() => { recent = new Map(); }, HOUR).unref();

  const create = async (request, response, days) => {
    const client = clientOf(request);
    const count = recent.get(client) ?? 0;
    if (count >= MOST_PER_HOUR) return response.writeHead(429).end('Too many links were created. Try again in an hour.');
    if (!(days >= 1 && days <= LONGEST_DAYS)) return response.writeHead(400).end('Wrong duration.');
    recent.set(client, count + 1);
    const content = await receive(request);
    if (!content) return response.writeHead(413, { Connection: 'close' }).end(`A link holds at most ${LARGEST / 2 ** 20} MB.`);
    if (stored + content.length > MOST_STORED) return response.writeHead(507).end('The server has no space left for links.');
    const [id, secret] = [randomBytes(8).toString('base64url').slice(0, 10), randomBytes(16).toString('base64url')];
    const expires = Date.now() + days * DAY;
    const name = `${id}.${expires}.${digest(secret)}`;
    await writeFile(join(directory, name), content);
    remember(name, content.length);
    return response.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id, secret, expires }));
  };

  return async function serveShare(request, response) {
    const { pathname, searchParams } = new URL(request.url, 'http://localhost');
    if (request.headers['sec-fetch-site'] !== 'same-origin') return response.writeHead(403).end();
    if (request.method === 'POST' && pathname === '/') return create(request, response, Number(searchParams.get('days')));
    const id = pathname.slice(1);
    const share = shares.get(id);
    if (!share || share.expires < Date.now()) return response.writeHead(404).end('This link has expired, or its owner removed it.');
    if (request.method === 'GET') return response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }).end(await readFile(share.path));
    if (request.method !== 'DELETE') return response.writeHead(405).end();
    if (!timingSafeEqual(Buffer.from(digest(request.headers['x-secret'] ?? '')), Buffer.from(share.owner))) return response.writeHead(403).end();
    await remove(id);
    return response.writeHead(204).end();
  };
}
