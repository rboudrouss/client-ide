import { Buffer } from '@jspm/core/nodelibs/buffer';
import EventEmitter from '@jspm/core/nodelibs/events';
import { Readable, Writable } from '@jspm/core/nodelibs/stream';
import { trackedStream } from './activity.js';
import { createHttpServer, ServerResponse, STATUS_CODES } from './http-server.js';
import { readFrom } from './streams.js';

const METHODS = ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'];
const FORBIDDEN = /^(connection|content-length|host|transfer-encoding|accept-encoding)$/i;

class IncomingMessage extends Readable {
  constructor({ status, statusText, headers, body }) {
    super(body ? { read: readFrom(body).read } : { read() { this.push(null); } });
    Object.assign(this, { statusCode: status, statusMessage: statusText, httpVersion: '1.1', headers: {}, rawHeaders: headers.flat(), trailers: {}, rawTrailers: [], complete: true, socket: new EventEmitter() });
    for (const [name, value] of headers) {
      if (name === 'set-cookie') (this.headers[name] ??= []).push(value);
      else if (name !== 'content-encoding' && name !== 'content-length') this.headers[name] = value;
    }
  }

  setTimeout = () => this;
}

const asOptions = (url, options) => {
  if (typeof url !== 'string' && !(url instanceof URL)) return { ...options, ...url };
  const { protocol, hostname, port, pathname, search, username, password } = new URL(url);
  return { hostname, port, path: `${pathname}${search}`, protocol, ...username && { auth: `${username}:${password}` }, ...options };
};

export function createHttp(bridge, protocol, { net, activity }) {
  class ClientRequest extends Writable {
    #headers = new Map();
    #chunks = [];
    #aborted = false;

    constructor(options) {
      super({ autoDestroy: false });
      const { method = 'GET', headers = {}, hostname, host = 'localhost', port, path = '/', auth } = options;
      const scheme = options.protocol ?? protocol;
      Object.assign(this, { method, path, host: hostname ?? host, protocol: scheme, socket: new EventEmitter() });
      this.url = `${scheme}//${hostname ?? host}${port ? `:${port}` : ''}${path}`;
      for (const [name, value] of Array.isArray(headers) ? headers : Object.entries(headers)) this.setHeader(name, value);
      if (auth) this.setHeader('authorization', `Basic ${Buffer.from(auth).toString('base64')}`);
      options.signal?.addEventListener('abort', () => this.destroy(options.signal.reason));
    }

    setHeader(name, value) {
      if (value !== undefined) this.#headers.set(name.toLowerCase(), value);
      return this;
    }

    getHeader = (name) => this.#headers.get(name.toLowerCase());
    hasHeader = (name) => this.#headers.has(name.toLowerCase());
    removeHeader = (name) => { this.#headers.delete(name.toLowerCase()); };
    getHeaders = () => Object.fromEntries(this.#headers);
    getHeaderNames = () => [...this.#headers.keys()];
    flushHeaders() {}
    setNoDelay() {}
    setSocketKeepAlive() {}
    setTimeout = () => this;

    abort() {
      this.destroy();
    }

    _write(chunk, _, callback) {
      this.#chunks.push(chunk);
      callback();
    }

    _final(callback) {
      callback();
      const headers = [...this.#headers].filter(([name]) => !FORBIDDEN.test(name)).map(([name, value]) => [name, String(value)]);
      bridge.call('fetch', [this.url, { method: this.method, headers, body: new Uint8Array(Buffer.concat(this.#chunks)) }]).then((answer) => {
        if (!this.#aborted) this.emit('response', new IncomingMessage({ ...answer, body: answer.body && trackedStream(activity, answer.body) }));
      }, (error) => this.emit('error', Object.assign(error, { code: error.code ?? 'ENOTFOUND' })));
    }

    _destroy(error, callback) {
      this.#aborted = true;
      callback(error);
    }
  }

  class Agent extends EventEmitter {
    constructor(options = {}) {
      super();
      Object.assign(this, { options, protocol, defaultPort: protocol === 'https:' ? 443 : 80, maxSockets: Infinity, sockets: {}, requests: {}, freeSockets: {} });
    }

    destroy() {}
  }

  const request = (url, ...rest) => {
    const callback = typeof rest.at(-1) === 'function' ? rest.pop() : undefined;
    const created = new ClientRequest(asOptions(url, rest[0]));
    if (callback) created.once('response', callback);
    return created;
  };
  const get = (...args) => {
    const created = request(...args);
    created.end();
    return created;
  };
  const Server = createHttpServer(net);
  return { Agent, ClientRequest, IncomingMessage, METHODS, STATUS_CODES, ServerResponse, Server, createServer: (...args) => new Server(...args), get, globalAgent: new Agent(), maxHeaderSize: 16384, request };
}

export const createFetch = (bridge, activity) => async (input, init) => {
  const request = new Request(input, init);
  const body = new Uint8Array(await request.arrayBuffer());
  const headers = [...new Headers(init?.headers ?? request.headers)];
  const { status, statusText, headers: received, body: content } = await bridge.call('fetch', [request.url, { method: request.method, headers, body }]);
  const response = new Response([101, 204, 205, 304].includes(status) ? null : content && trackedStream(activity, content), { status, statusText, headers: received });
  return Object.defineProperty(response, 'url', { value: request.url });
};
