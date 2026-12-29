import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };

export const ISOLATION = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless', 'Document-Isolation-Policy': 'isolate-and-credentialless' };

export function serveFile(root, path, request, response, caching = 'no-cache') {
  const named = join(root, normalize(join('/', path)));
  const compressed = /\bbr\b/.test(request.headers['accept-encoding'] ?? '') && !request.headers.range && existsSync(`${named}.br`);
  const file = compressed ? `${named}.br` : named;
  const headers = { ...ISOLATION, 'Accept-Ranges': 'bytes', 'Cache-Control': caching, 'Content-Type': TYPES[extname(named)] ?? 'application/octet-stream' };
  if (compressed) headers['Content-Encoding'] = 'br';
  const stats = statSync(file, { throwIfNoEntry: false });
  if (!stats?.isFile()) return response.writeHead(404, headers).end();
  headers['Last-Modified'] = stats.mtime.toUTCString();
  headers.ETag = `"${stats.size}-${stats.mtimeMs}"`;
  if (request.headers['if-none-match'] === headers.ETag) return response.writeHead(304, headers).end();
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
  const start = range ? Number(range[1]) : 0;
  const end = Math.min(range?.[2] ? Number(range[2]) : Infinity, stats.size - 1);
  headers['Content-Length'] = end - start + 1;
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${stats.size}`;
  response.writeHead(range ? 206 : 200, headers);
  if (request.method === 'HEAD' || !stats.size) return response.end();
  return createReadStream(file, { start, end }).pipe(response);
}
