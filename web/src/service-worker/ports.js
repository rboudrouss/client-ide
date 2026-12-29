import { addressOf, parseAddress } from '../ports/address.js';
import { prepareDocument } from './document.js';
import { cookies, headersFor, keepCookies } from './headers.js';
import './lifecycle.js';
import { answerOffline } from './offline.js';

const ANSWER_DELAY = 5000;
const OWN_PAGE = '/ports.html';
const PREPARATION = '/prepare-document.js';
const DOCTYPE = /^(?:ï»¿)?\s*(?:<!--.*?-->\s*)*<!doctype[^>]*>/is;
const DOCTYPE_WITHIN = 1024;

const redirect = (location) => new Response(null, { status: 307, headers: { ...Object.fromEntries(headersFor()), location } });
const addressAt = (url) => (url && new URL(url).origin === self.location.origin ? parseAddress(new URL(url).pathname) : undefined);
const openPages = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

async function parentOf({ request, clientId }) {
  if (request.mode === 'navigate') return addressAt(request.referrer) ?? (await openPages()).map(({ url }) => addressAt(url)).find(Boolean);
  const client = await self.clients.get(clientId);
  return addressAt(client?.url) ?? addressAt(request.referrer);
}

const askPage = (client, request) => new Promise((resolve, reject) => {
  const { port1, port2 } = new MessageChannel();
  const timer = setTimeout(() => reject(new Error('no answer')), ANSWER_DELAY);
  port1.onmessage = ({ data }) => {
    clearTimeout(timer);
    if (data === 'accepted') return;
    port1.close();
    if (data) resolve(data);
    else reject(new Error('another machine'));
  };
  client.postMessage({ request, answer: port2 }, [port2]);
});

const ask = async (request) => Promise.any((await openPages()).filter(({ url }) => !addressAt(url)).map((page) => askPage(page, request)));

function withPreparation(content) {
  const script = new TextEncoder().encode(`<script src="${PREPARATION}"></script>`);
  let started = false;
  return content.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      if (started) {
        controller.enqueue(chunk);
        return;
      }
      started = true;
      const start = DOCTYPE.exec(String.fromCharCode(...chunk.subarray(0, DOCTYPE_WITHIN)))?.[0].length ?? 0;
      for (const part of [chunk.subarray(0, start), script, chunk.subarray(start)]) controller.enqueue(part);
    },
  }));
}

async function answerFromPort(event) {
  const { request } = event;
  const url = new URL(request.url);
  const address = parseAddress(url.pathname);
  if (!address) {
    const parent = await parentOf(event);
    return parent ? redirect(addressOf(parent.machine, parent.port, url.pathname) + url.search) : fetch(request);
  }
  const { machine, port, path } = address;
  if (!path) return redirect(`${url.pathname}/${url.search}`);
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
  const cookie = await cookies();
  try {
    const { status, statusText, headers, content } = await ask({ machine, port, path: path + url.search, method: request.method, headers: [...request.headers, ...(cookie ? [['cookie', cookie]] : [])], body });
    await keepCookies(headers);
    const answered = headersFor(headers);
    const isDocument = request.mode === 'navigate' && content instanceof ReadableStream && /^text\/html/i.test(answered.get('content-type'));
    return new Response(isDocument ? withPreparation(content) : content, { status, statusText, headers: answered });
  } catch {
    return new Response('This machine is not running any more.', { status: 502, headers: headersFor() });
  }
}

const preparation = () => new Response(`(${prepareDocument})()`, { headers: headersFor([['content-type', 'text/javascript']]) });

addEventListener('fetch', (event) => {
  const { origin, pathname } = new URL(event.request.url);
  if (origin !== self.location.origin) return;
  if (pathname === OWN_PAGE) return void answerOffline(event);
  event.respondWith(pathname === PREPARATION ? preparation() : answerFromPort(event));
});

async function openSocket({ machine, port, path, protocols }, answer) {
  try {
    const cookie = await cookies();
    const { socket } = await ask({ machine, port, path, protocols, headers: cookie ? [['cookie', cookie]] : [] });
    answer.postMessage('connected', [socket]);
  } catch {
    answer.postMessage('failed');
  }
}

addEventListener('message', (event) => event.waitUntil(openSocket(event.data, event.ports[0])));
