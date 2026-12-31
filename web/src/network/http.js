import { concatenate } from './bytes.js';

const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'content-length', 'content-encoding', 'proxy-connection', 'te', 'trailer']);
const BODYLESS = new Set([204, 304]);
const MAX_HEAD = 65_536;
const EMPTY = new Uint8Array(0);

const latin1 = new TextDecoder('latin1');
const encode = (text) => new TextEncoder().encode(text);

const indexOf = (bytes, text) => latin1.decode(bytes).indexOf(text);

class Incoming {
  #data = EMPTY;
  #ended = false;
  #wake = () => {};

  push(data) {
    this.#data = concatenate(this.#data, data);
    this.#wake();
  }

  end() {
    this.#ended = true;
    this.#wake();
  }

  async #more() {
    if (this.#ended) return false;
    await new Promise((resolve) => { this.#wake = resolve; });
    return true;
  }

  take(length) {
    const taken = this.#data.slice(0, length);
    this.#data = this.#data.subarray(length);
    return taken;
  }

  async until(separator) {
    for (;;) {
      const end = indexOf(this.#data, separator);
      if (end >= 0) return latin1.decode(this.take(end + separator.length)).slice(0, -separator.length);
      if (this.#data.length > MAX_HEAD || !await this.#more()) return undefined;
    }
  }

  async exactly(length) {
    while (this.#data.length < length) if (!await this.#more()) throw new Error('the request ended early');
    return this.take(length);
  }

  async chunked() {
    const chunks = [];
    for (;;) {
      const size = parseInt(await this.until('\r\n'), 16);
      if (!size) break;
      chunks.push(await this.exactly(size));
      await this.until('\r\n');
    }
    while (await this.until('\r\n'));
    return concatenate(...chunks);
  }
}

export class ConnectionClosed extends Error {}

async function readRequest(incoming, scheme, defaultHost) {
  const head = await incoming.until('\r\n\r\n');
  if (head === undefined) return undefined;
  const [first, ...lines] = head.trimStart().split('\r\n');
  const [method, target, version] = first.split(' ');
  const headers = new Headers();
  for (const line of lines) headers.append(line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim());
  const length = Number(headers.get('content-length') ?? 0);
  const chunked = /chunked/i.test(headers.get('transfer-encoding') ?? '');
  const host = headers.get('host') ?? defaultHost;
  const keepAlive = version === 'HTTP/1.0' ? /keep-alive/i.test(headers.get('connection') ?? '') : !/close/i.test(headers.get('connection') ?? '');
  const readBody = () => (chunked ? incoming.chunked() : incoming.exactly(length));
  const url = /^https?:/.test(target) ? target : `${scheme}://${host}${target}`;
  return { method, url, headers, readBody, hasBody: chunked || length > 0, expectsContinue: /100-continue/i.test(headers.get('expect') ?? ''), keepAlive };
}

function lengthOf({ body, headers, type }, method) {
  if (!body && method !== 'HEAD') return '0';
  const mayBeCompressed = headers.has('content-encoding') || type === 'cors';
  return mayBeCompressed ? null : headers.get('content-length');
}

async function writeResponse(output, { method, keepAlive }, response) {
  const bodyless = method === 'HEAD' || BODYLESS.has(response.status) || !response.body;
  const length = lengthOf(response, method);
  const chunked = !bodyless && length === null;
  const lines = [`HTTP/1.1 ${response.status} ${response.statusText || 'Status'}`];
  response.headers.forEach((value, name) => { if (!HOP_BY_HOP.has(name)) lines.push(`${name}: ${value}`); });
  if (length !== null && !BODYLESS.has(response.status)) lines.push(`content-length: ${length}`);
  if (chunked) lines.push('transfer-encoding: chunked');
  lines.push(`connection: ${keepAlive ? 'keep-alive' : 'close'}`, '', '');
  await output.write(encode(lines.join('\r\n')));
  if (bodyless) return;
  for await (const chunk of response.body) {
    if (!chunk.length) continue;
    await output.write(chunked ? concatenate(encode(`${chunk.length.toString(16)}\r\n`), chunk, encode('\r\n')) : chunk);
  }
  if (chunked) await output.write(encode('0\r\n\r\n'));
}

function ignoreClosed(error) {
  if (!(error instanceof ConnectionClosed)) throw error;
}

export class HttpServer {
  #incoming = new Incoming();

  constructor({ scheme, host, output, answer }) {
    this.finished = this.#serve(scheme, host, output, answer).catch(ignoreClosed).finally(() => output.end());
  }

  receive(data) {
    this.#incoming.push(data);
  }

  end() {
    this.#incoming.end();
  }

  async #serve(scheme, host, output, answer) {
    for (;;) {
      const request = await readRequest(this.#incoming, scheme, host);
      if (!request) return;
      if (request.expectsContinue) await output.write(encode('HTTP/1.1 100 Continue\r\n\r\n'));
      request.body = request.hasBody ? await request.readBody() : undefined;
      const response = await answer(request).catch((error) => new Response(`${error.message}\n`, { status: 502, statusText: 'Bad Gateway' }));
      await writeResponse(output, request, response);
      if (!request.keepAlive) return;
    }
  }
}
