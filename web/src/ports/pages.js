import { extname, normalize } from '@jspm/core/nodelibs/path';
import * as vscode from 'vscode';
import { PROJECT } from '../projects/current.js';

export const PAGES_PORT = 0;
const CHANGES = '/.client-ide/changes';
const CHANGE_DELAY = 100;
const PAGE = /\.(html?|svg)$/i;
const TEXT = 'text/plain; charset=utf-8';
const TYPES = {
  css: 'text/css; charset=utf-8', csv: TEXT, gif: 'image/gif', htm: 'text/html; charset=utf-8', html: 'text/html; charset=utf-8', ico: 'image/x-icon', jpeg: 'image/jpeg',
  jpg: 'image/jpeg', js: 'text/javascript; charset=utf-8', json: 'application/json', md: TEXT, mjs: 'text/javascript; charset=utf-8', mp3: 'audio/mpeg', mp4: 'video/mp4', pdf: 'application/pdf',
  png: 'image/png', svg: 'image/svg+xml', ttf: 'font/ttf', txt: TEXT, wasm: 'application/wasm', wav: 'audio/wav', webm: 'video/webm', webp: 'image/webp', woff2: 'font/woff2', xml: 'application/xml',
};

export const isPage = (path) => PAGE.test(path);

const shown = new Set();
const listeners = new Set();

export function watchPages(files) {
  let timer;
  files.onDidChangeFile((changes) => {
    if (!changes.some(({ resource }) => shown.has(resource.path))) return;
    clearTimeout(timer);
    timer = setTimeout(() => listeners.forEach((listener) => listener()), CHANGE_DELAY);
  });
}

const changes = () => {
  let listener;
  return new ReadableStream({
    start(controller) {
      listener = () => controller.enqueue(new TextEncoder().encode('data: changed\n\n'));
      listeners.add(listener);
    },
    cancel: () => listeners.delete(listener),
  });
};

const reloader = (address) => `<script>new EventSource('${CHANGES}').onmessage = () => location.replace(${JSON.stringify(address)} + location.search + location.hash);</script>`;

const read = (path) => vscode.workspace.fs.readFile(vscode.Uri.file(path)).then((content) => ({ content }), ({ message }) => ({ message }));

export async function answerWithFile(requested, addressOf) {
  const respond = (status, type, content) => ({ status, statusText: '', headers: [['content-type', type], ['cache-control', 'no-store']], content });
  const { pathname } = new URL(requested, 'http://localhost');
  if (pathname === CHANGES) return respond(200, 'text/event-stream', changes());
  const path = normalize(decodeURIComponent(pathname)) + (pathname.endsWith('/') ? 'index.html' : '');
  const file = `${PROJECT}${path}`;
  shown.add(file);
  const { content, message } = await read(file);
  if (!content) return respond(404, TEXT, message);
  const type = TYPES[extname(path).slice(1).toLowerCase()] ?? 'application/octet-stream';
  return respond(200, type, type.startsWith('text/html') ? new TextDecoder().decode(content) + reloader(addressOf(pathname)) : content);
}
