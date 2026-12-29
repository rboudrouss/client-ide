import { Readable } from 'node:stream';
import hosts from './proxied-hosts.json' with { type: 'json' };

const PROXIED = new Set(hosts);
const DROPPED = new Set(['connection', 'content-encoding', 'content-length', 'keep-alive', 'location', 'set-cookie', 'transfer-encoding']);
const FORWARDED = ['accept', 'authorization', 'content-encoding', 'content-type', 'git-protocol', 'range', 'user-agent'];

export async function proxy(request, response) {
  const target = new URL(`https:/${request.url}`);
  if (!PROXIED.has(target.host) || request.headers['sec-fetch-site'] !== 'same-origin') return response.writeHead(403).end();
  const answer = await fetch(target, {
    method: request.method,
    headers: FORWARDED.filter((name) => request.headers[name]).map((name) => [name, request.headers[name]]),
    body: request.method === 'POST' ? Readable.toWeb(request) : undefined,
    duplex: 'half',
    redirect: 'manual',
  });
  const headers = Object.fromEntries([...answer.headers].filter(([name]) => !DROPPED.has(name)));
  const location = answer.headers.get('location');
  if (location) headers.location = `/proxy/${new URL(location, target).href.replace('https://', '')}`;
  response.writeHead(answer.status, headers);
  return answer.body ? Readable.fromWeb(answer.body).pipe(response) : response.end();
}
