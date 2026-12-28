const COMPRESSION = 'deflate-raw';
const INLINE = 'share';
const STORED = 'shared';
const OLD = 'files';
const URL_SAFE = { alphabet: 'base64url', omitPadding: true };
const KEY = { name: 'AES-GCM', length: 128 };
const USED_ONCE = { name: 'AES-GCM', iv: new Uint8Array(12) };
const SHARES = '/api/shares';

const transform = async (bytes, stream) => new Response(new Blob([bytes]).stream().pipeThrough(stream)).bytes();

function asText(content) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content);
  } catch {
    return { base64: content.toBase64() };
  }
}

const asBytes = (content) => (typeof content === 'string' ? new TextEncoder().encode(content) : Uint8Array.fromBase64(content.base64));

const encode = ({ files, ...rest }) => transform(JSON.stringify({ ...rest, files: files.map(({ path, mode, content }) => [path, mode, asText(content)]) }), new CompressionStream(COMPRESSION));

async function decode(bytes) {
  const { files, ...rest } = JSON.parse(new TextDecoder().decode(await transform(bytes, new DecompressionStream(COMPRESSION))));
  return { ...rest, files: files.map(([path, mode, content]) => ({ path, mode, content: asBytes(content) })) };
}

async function decodeOld(bytes) {
  const files = JSON.parse(new TextDecoder().decode(await transform(bytes, new DecompressionStream(COMPRESSION))));
  return { files: files.map(([path, mode, content]) => ({ path, mode, content: Uint8Array.fromBase64(content) })) };
}

const addressWith = (parameter, value) => `${window.location.origin}/#${parameter}=${value}`;

export const inlineLink = async (shared) => addressWith(INLINE, (await encode(shared)).toBase64(URL_SAFE));

async function asked(request) {
  const response = await request;
  if (!response.ok) throw new Error(await response.text() || `The server answers ${response.status}.`);
  return response;
}

export async function storeLink(shared, days) {
  const key = await crypto.subtle.generateKey(KEY, true, ['encrypt']);
  const body = await crypto.subtle.encrypt(USED_ONCE, key, await encode(shared));
  const { id, secret, expires } = await (await asked(fetch(`${SHARES}?days=${days}`, { method: 'POST', body }))).json();
  const exported = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  return { id, secret, expires, address: addressWith(STORED, `${id}.${exported.toBase64(URL_SAFE)}`) };
}

export async function deleteLink({ id, secret }) {
  const response = await fetch(`${SHARES}/${id}`, { method: 'DELETE', headers: { 'X-Secret': secret } });
  if (!response.ok && response.status !== 404) throw new Error(`The server answers ${response.status}.`);
}

async function readStored(value) {
  const [id, exported] = value.split('.');
  const encrypted = await (await asked(fetch(`${SHARES}/${id}`))).arrayBuffer();
  const key = await crypto.subtle.importKey('raw', Uint8Array.fromBase64(exported, URL_SAFE), KEY, false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt(USED_ONCE, key, encrypted));
}

const digestOf = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).slice(0, 4).toHex();

export async function readLink(hash) {
  const parameters = new URLSearchParams(hash.slice(1));
  const inline = parameters.get(INLINE) ?? parameters.get(OLD);
  const stored = parameters.get(STORED);
  if (!inline && !stored) return undefined;
  const bytes = stored ? await readStored(stored) : Uint8Array.fromBase64(inline, URL_SAFE);
  return { ...await (parameters.has(OLD) ? decodeOld : decode)(bytes), digest: await digestOf(bytes) };
}
