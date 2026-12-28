import { addressOf, parseAddress } from '../ports/address.js';

const ANSWER_DELAY = 5000;
const HEADERS = { 'Cross-Origin-Embedder-Policy': 'credentialless', 'Cross-Origin-Resource-Policy': 'same-origin' };

const parentOf = ({ referrer }) => referrer && new URL(referrer).origin === self.location.origin && parseAddress(new URL(referrer).pathname);

export const concernsPort = (request) => Boolean(parseAddress(new URL(request.url).pathname) ?? parentOf(request));

const ask = (client, request, transfer) => new Promise((resolve, reject) => {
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

export async function answerFromPort(request) {
  const url = new URL(request.url);
  const address = parseAddress(url.pathname);
  if (!address) {
    const { machine, port } = parentOf(request);
    return Response.redirect(addressOf(machine, port, url.pathname) + url.search, 307);
  }
  const { machine, port, path } = address;
  if (!path) return Response.redirect(`${url.pathname}/${url.search}`, 307);
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
  const asked = { machine, port, path: path + url.search, method: request.method, headers: [...request.headers], body };
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  try {
    const { status, statusText, headers, content } = await Promise.any(pages.filter(({ url }) => !parseAddress(new URL(url).pathname)).map((page) => ask(page, asked)));
    return new Response(content, { status, statusText, headers: { ...Object.fromEntries(headers), ...HEADERS } });
  } catch {
    return new Response('This machine is not running any more.', { status: 502, headers: HEADERS });
  }
}
