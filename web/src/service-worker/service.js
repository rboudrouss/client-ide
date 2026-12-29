import { archivePath, EXTENSIONS, EXTENSIONS_CACHE } from '../extensions/paths.js';
import { ZipArchive } from '../zip.js';
import './lifecycle.js';
import { answerOffline } from './offline.js';

const TYPES = {
  css: 'text/css', gif: 'image/gif', html: 'text/html', jpg: 'image/jpeg', js: 'text/javascript', json: 'application/json', md: 'text/markdown',
  mjs: 'text/javascript', png: 'image/png', svg: 'image/svg+xml', ttf: 'font/ttf', wasm: 'application/wasm', webp: 'image/webp', woff: 'font/woff', woff2: 'font/woff2',
};
const HEADERS = { 'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless', 'Cache-Control': 'no-cache' };

const archives = new Map();

async function openArchive(directory) {
  const cache = await caches.open(EXTENSIONS_CACHE);
  const stored = await cache.match(archivePath(directory));
  return stored && ZipArchive.open(await stored.blob());
}

async function serveExtensionFile(pathname) {
  const [directory, ...path] = decodeURIComponent(pathname.slice(EXTENSIONS.length + 1)).split('/').filter(Boolean);
  if (!archives.has(directory)) archives.set(directory, openArchive(directory));
  const archive = await archives.get(directory);
  if (!archive) archives.delete(directory);
  const content = await archive?.read(`extension/${path.join('/')}`);
  if (!content) return new Response('not found', { status: 404, headers: HEADERS });
  const type = TYPES[path.at(-1).split('.').at(-1).toLowerCase()] ?? 'application/octet-stream';
  return new Response(content, { headers: { ...HEADERS, 'Content-Type': type } });
}

addEventListener('fetch', (event) => {
  const { origin, pathname } = new URL(event.request.url);
  if (origin !== location.origin) return;
  if (pathname.startsWith(`${EXTENSIONS}/`)) event.respondWith(serveExtensionFile(pathname));
  else answerOffline(event);
});

addEventListener('message', (event) => {
  const { data: { host, page }, ports: [port], source } = event;
  if (page) event.waitUntil(clients.get(host).then((client) => client?.postMessage({ page }, [port])));
  else port.postMessage(source.id);
});
