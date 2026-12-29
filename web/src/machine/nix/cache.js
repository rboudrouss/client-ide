import { answerFromBrowser } from '../../network/fetch.js';
import { canUnpack } from './unpack.js';

const INFORMATION = /\/[0-9a-z]{32}\.narinfo$/;
const UNPACKED = /\.unpacked-([a-z0-9]+)$/;

const get = (url) => answerFromBrowser({ method: 'GET', url, headers: new Headers() });

export const fieldOf = (information, name) => new RegExp(`^${name}: (.*)$`, 'm').exec(information)?.[1];

export function withArchiveAt(information, url) {
  return information.replace(/^FileHash: .*\n/m, '').replace(/^URL: .*$/m, `URL: ${url}`).replace(/^Compression: .*$/m, 'Compression: none');
}

function withoutCompression(information, url) {
  const compression = fieldOf(information, 'Compression');
  if (!canUnpack(compression)) return information;
  const archive = new URL(`${fieldOf(information, 'URL')}.unpacked-${compression}`, url);
  archive.protocol = 'http:';
  return withArchiveAt(information, archive);
}

let worker;
let opened = 0;
const opening = new Map();

function startWorker() {
  worker = new Worker(new URL('./unpack.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data: { id, stream, message } }) => {
    const { resolve, reject } = opening.get(id);
    opening.delete(id);
    if (stream) resolve(stream);
    else reject(new Error(message));
  };
  return worker;
}

export function openArchive(url, compression) {
  const { promise, ...settle } = Promise.withResolvers();
  const id = opened++;
  opening.set(id, settle);
  (worker ?? startWorker()).postMessage({ id, url, compression });
  return promise;
}

export async function informationAt(url) {
  const response = await get(url);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
}

export const isFromCache = ({ method, url }) => method === 'GET' && (INFORMATION.test(url) || UNPACKED.test(url));

export async function answerFromCache({ url }) {
  const [mark, compression] = UNPACKED.exec(url) ?? [];
  if (mark) return new Response(await openArchive(url.slice(0, -mark.length), compression));
  const information = await informationAt(url);
  return information === undefined ? new Response(null, { status: 404 }) : new Response(withoutCompression(information, url));
}
