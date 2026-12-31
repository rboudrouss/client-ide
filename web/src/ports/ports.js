import { getService, IOpenerService } from '@codingame/monaco-vscode-api';
import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import { fetchOver } from 'unkernel-source/core/http.ts';
import * as vscode from 'vscode';
import { registerCommand } from '../commands.js';
import { addressOf } from './address.js';
import { connectPorts, ORIGIN } from './connection.js';
import { answerWithFile, PAGES_PORT } from './pages.js';
import { openSocket } from './socket.js';

const MACHINE = crypto.getRandomValues(new Uint8Array(4)).toHex();
const EMPTY = new Set([101, 204, 205, 304]);
const LOCAL_ADDRESS = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)/g;
const LOCAL_ADDRESS_START = new RegExp(`^${LOCAL_ADDRESS.source}`);
const NAMED_PORT = new RegExp(`(?:${LOCAL_ADDRESS.source}|\\bport\\W{1,3}(\\d{2,5})|\\blistening\\b[^\\n]{0,40}?:(\\d{2,5}))\\b`, 'gi');
const STYLE = /\x1b\[[\d;]*m/g;
const LISTENING = '0A';
const BETWEEN_ATTEMPTS = 500;
const LONGEST_START = 30_000;
const LONGEST_INSTALLATION = 300_000;
const LISTENING_PORTS = 'cat /proc/net/tcp /proc/net/tcp6 2>/dev/null';

const previewAddress = (port, path) => new URL(addressOf(MACHINE, port, path), ORIGIN).href;

async function answer(guest, { port, path, method, headers, body }) {
  if (port === PAGES_PORT) return answerWithFile(path, (page) => previewAddress(PAGES_PORT, page));
  const vm = await guest;
  try {
    const response = await fetchOver((number, options) => vm.connect(number, options), `http://localhost:${port}${path}`, { method, headers: [...headers, ['accept-encoding', 'identity']], body, redirect: 'manual' });
    const received = [...response.headers].map(([name, value]) => (name === 'location' ? [name, value.replace(LOCAL_ADDRESS, (_, other) => previewAddress(other, '')).replace(/^\//, `${previewAddress(port, '')}/`)] : [name, value]));
    return { status: response.status, statusText: response.statusText, headers: received, content: EMPTY.has(response.status) ? null : response.body };
  } catch (error) {
    return { status: 502, statusText: 'Bad Gateway', headers: [['content-type', 'text/plain']], content: `Port ${port}: ${error.message}` };
  }
}

let connection;
const connect = (guest) => {
  connection ??= connectPorts(async ({ request, answer: channel }) => {
    if (request.machine !== MACHINE) {
      channel.postMessage(undefined);
      return;
    }
    channel.postMessage('accepted');
    if (request.protocols) {
      const socket = openSocket(await guest, request);
      channel.postMessage({ socket }, [socket]);
      return;
    }
    const response = await answer(guest, request);
    channel.postMessage(response, response.content instanceof ReadableStream ? [response.content] : []);
  });
  return connection;
};

async function listeningSockets(guest) {
  const vm = await guest;
  const { stdout } = await vm.exec('sh', ['-c', LISTENING_PORTS]);
  const sockets = stdout.split('\n').map((line) => line.trim().split(/\s+/)).filter(([, , , state]) => state === LISTENING);
  return new Map(sockets.map(([, local, , , , , , , , inode]) => [parseInt(local.split(':')[1], 16), inode]));
}

const listeningPorts = async (guest) => [...(await listeningSockets(guest)).keys()].sort((a, b) => a - b);

const openPreview = (port, path = '/') => vscode.commands.executeCommand('simpleBrowser.api.open', vscode.Uri.parse(previewAddress(port, path)), { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true });

const announced = new Map();
const named = new Map();

async function socketOf(guest, port, longest) {
  named.set(port, Date.now());
  while (Date.now() - named.get(port) < longest) {
    const socket = (await listeningSockets(guest)).get(port);
    if (socket) return socket;
    await new Promise((resolve) => { setTimeout(resolve, BETWEEN_ATTEMPTS); });
  }
  return undefined;
}

let changing = new Set();
export const expectOtherServers = () => { changing = new Set(announced.keys()); };

async function announce(guest, port) {
  named.set(port, Date.now());
  const known = announced.get(port);
  if (announced.has(port) && !changing.delete(port)) return;
  announced.set(port, known);
  const socket = await socketOf(guest, port, LONGEST_START);
  if (socket) announced.set(port, socket);
  else announced.delete(port);
  if (!socket || socket === known) return;
  await connect(guest);
  const chosen = await vscode.window.showInformationMessage(`A program is listening on port ${port}.`, 'Open Preview', 'Open in New Tab');
  if (chosen === 'Open Preview') openPreview(port);
  if (chosen === 'Open in New Tab') window.open(previewAddress(port, '/'));
}

export async function openPort(guest, port) {
  announced.set(port, undefined);
  const socket = await socketOf(guest, port, LONGEST_INSTALLATION);
  if (!socket) return;
  announced.set(port, socket);
  await connect(guest);
  await openPreview(port);
}

export async function openPage(guest, path) {
  await connect(guest);
  await openPreview(PAGES_PORT, `/${path.split('/').map(encodeURIComponent).join('/')}`);
}

export function announcePorts(guest, output) {
  for (const [, ...ports] of output.replace(STYLE, '').matchAll(NAMED_PORT)) announce(guest, Number(ports.find(Boolean)));
}

const resolverFor = (guest) => ({
  async resolveExternalUri(uri) {
    const [, port] = LOCAL_ADDRESS_START.exec(uri.toString(true)) ?? [];
    if (!port) return undefined;
    await connect(guest);
    const resolved = vscode.Uri.parse(previewAddress(port, uri.path || '/')).with({ query: uri.query, fragment: uri.fragment });
    return { resolved, dispose() {} };
  },
});

export async function startPorts(guest) {
  (await getService(IOpenerService)).registerExternalUriResolver(resolverFor(guest));
  registerCommand({ id: 'ports.preview', category: 'Ports', title: 'Open Preview...', menu: { id: MenuId.MenubarViewMenu, group: '4_ports', order: 1 } }, async () => {
    const ports = await listeningPorts(guest);
    if (!ports.length) throw new Error('No program is listening on a port.');
    const port = ports.length === 1 ? String(ports[0]) : await vscode.window.showQuickPick(ports.map(String), { title: 'Open the preview of a port' });
    if (!port) return;
    await connect(guest);
    await openPreview(port);
  });
}
