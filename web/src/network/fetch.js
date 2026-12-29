import hosts from '../../proxied-hosts.json';
import { fetchPersistently, fetchTwice } from './persistent-fetch.js';

const PROXIED = new Set(hosts);
const CORS_SAFE = ['accept', 'authorization', 'content-type', 'range'];

export async function answerFromBrowser({ method, url, headers, body }) {
  const { host, pathname, search } = new URL(url);
  const proxied = PROXIED.has(host);
  const target = proxied ? `/proxy/${host}${pathname}${search}` : `https://${host}${pathname}${search}`;
  const forwarded = proxied ? headers : new Headers(CORS_SAFE.filter((name) => headers.has(name)).map((name) => [name, headers.get(name)]));
  const options = { method, headers: forwarded, body, credentials: 'omit' };
  try {
    return await (proxied ? fetchPersistently : fetchTwice)(target, options);
  } catch {
    if (proxied || !navigator.onLine) throw new Error(`${host} cannot be reached: the network does not answer`);
    throw new Error(`${host} cannot be reached from a browser: it does not allow requests from other sites`);
  }
}
