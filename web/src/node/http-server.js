import { Buffer } from '@jspm/core/nodelibs/buffer';
import { Readable, Writable } from '@jspm/core/nodelibs/stream';

const END_OF_HEAD = '\r\n\r\n';
const WITHOUT_BODY = new Set([204, 304]);

export const STATUS_CODES = {
  100: 'Continue', 101: 'Switching Protocols', 200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content', 206: 'Partial Content',
  301: 'Moved Permanently', 302: 'Found', 303: 'See Other', 304: 'Not Modified', 307: 'Temporary Redirect', 308: 'Permanent Redirect',
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 409: 'Conflict', 413: 'Payload Too Large',
  415: 'Unsupported Media Type', 426: 'Upgrade Required', 429: 'Too Many Requests',
  500: 'Internal Server Error', 501: 'Not Implemented', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout',
};

class Input {
  #socket;
  #rest = Buffer.alloc(0);

  constructor(socket) {
    this.#socket = socket;
  }

  async #more() {
    for (;;) {
      const chunk = this.#socket.read();
      if (chunk) {
        this.#rest = Buffer.concat([this.#rest, chunk]);
        return true;
      }
      if (this.#socket.readableEnded || this.#socket.destroyed) return false;
      await new Promise((resolve) => {
        const events = ['readable', 'end', 'close', 'error'];
        const wake = () => {
          for (const event of events) this.#socket.off(event, wake);
          resolve();
        };
        for (const event of events) this.#socket.on(event, wake);
      });
    }
  }

  async until(separator) {
    for (;;) {
      const end = this.#rest.indexOf(separator);
      if (end >= 0) {
        const text = this.#rest.toString('latin1', 0, end);
        this.#rest = this.#rest.subarray(end + separator.length);
        return text;
      }
      if (!await this.#more()) return undefined;
    }
  }

  async some(limit) {
    if (!this.#rest.length && !await this.#more()) throw Object.assign(new Error('aborted'), { code: 'ECONNRESET' });
    const taken = this.#rest.subarray(0, limit);
    this.#rest = this.#rest.subarray(taken.length);
    return taken;
  }

  takeRest() {
    const rest = this.#rest;
    this.#rest = Buffer.alloc(0);
    return rest;
  }
}

async function* bodyOf(input, headers) {
  if (/chunked/i.test(headers['transfer-encoding'])) {
    for (;;) {
      let size = parseInt(await input.until('\r\n'), 16);
      if (!size) break;
      while (size) {
        const chunk = await input.some(size);
        size -= chunk.length;
        yield chunk;
      }
      await input.until('\r\n');
    }
    while (await input.until('\r\n')) ;
    return;
  }
  for (let left = Number(headers['content-length'] ?? 0); left;) {
    const chunk = await input.some(left);
    left -= chunk.length;
    yield chunk;
  }
}

function parseHead(text) {
  const [start, ...lines] = text.replace(/^(\r\n)+/, '').split('\r\n');
  const [method, url, protocol] = start.split(' ');
  const rawHeaders = lines.flatMap((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]);
  const headers = {};
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i].toLowerCase();
    if (name === 'set-cookie') (headers[name] ??= []).push(rawHeaders[i + 1]);
    else headers[name] = name in headers ? `${headers[name]}, ${rawHeaders[i + 1]}` : rawHeaders[i + 1];
  }
  return { method, url, httpVersion: protocol?.slice('HTTP/'.length), headers, rawHeaders };
}

export class ServerResponse extends Writable {
  statusCode = 200;
  statusMessage;
  headersSent = false;
  sendDate = true;
  #headers = new Map();
  #chunked = false;
  #hidden;

  constructor(request) {
    super();
    this.req = request;
    this.socket = request.socket;
    this.connection = request.socket;
    this.#hidden = request.method === 'HEAD';
    this.shouldKeepAlive = request.httpVersion === '1.1' ? !/close/i.test(request.headers.connection) : /keep-alive/i.test(request.headers.connection);
  }

  setHeader(name, value) {
    this.#headers.set(name.toLowerCase(), [name, value]);
    return this;
  }

  getHeader = (name) => this.#headers.get(name.toLowerCase())?.[1];
  hasHeader = (name) => this.#headers.has(name.toLowerCase());
  removeHeader = (name) => { this.#headers.delete(name.toLowerCase()); };
  getHeaders = () => Object.fromEntries([...this.#headers].map(([key, [, value]]) => [key, value]));
  getHeaderNames = () => [...this.#headers.keys()];
  setTimeout = () => this;
  writeContinue() {}

  writeHead(status, message, headers = message) {
    this.statusCode = status;
    if (typeof message === 'string') this.statusMessage = message;
    if (typeof headers === 'object') for (const [name, value] of Object.entries(headers)) this.setHeader(name, value);
    return this;
  }

  flushHeaders() {
    if (!this.headersSent) this.#sendHead();
  }

  #sendHead(size) {
    this.headersSent = true;
    const empty = WITHOUT_BODY.has(this.statusCode);
    if (!empty && !this.hasHeader('content-length') && !this.hasHeader('transfer-encoding')) {
      if (size === undefined) this.setHeader('Transfer-Encoding', 'chunked');
      else this.setHeader('Content-Length', size);
    }
    this.#chunked = !this.#hidden && /chunked/i.test(this.getHeader('transfer-encoding'));
    if (this.sendDate && !this.hasHeader('date')) this.setHeader('Date', new Date().toUTCString());
    if (!this.hasHeader('connection')) this.setHeader('Connection', this.shouldKeepAlive ? 'keep-alive' : 'close');
    const lines = [...this.#headers.values()].flatMap(([name, value]) => [value].flat().map((item) => `${name}: ${item}\r\n`));
    this.socket.write(`HTTP/1.1 ${this.statusCode} ${this.statusMessage ?? STATUS_CODES[this.statusCode] ?? ''}\r\n${lines.join('')}\r\n`, 'latin1');
  }

  end(chunk, encoding, callback) {
    if (!this.headersSent && this.writableLength === 0) {
      const last = typeof chunk === 'function' || chunk == null ? '' : chunk;
      this.#sendHead(typeof last === 'string' ? Buffer.byteLength(last, typeof encoding === 'string' ? encoding : 'utf8') : last.length);
    }
    return super.end(chunk, encoding, callback);
  }

  _write(chunk, _, callback) {
    if (!this.headersSent) this.#sendHead();
    if (this.#hidden || !chunk.length) {
      callback();
      return;
    }
    if (this.#chunked) this.socket.write(`${chunk.length.toString(16)}\r\n`);
    this.socket.write(chunk, this.#chunked ? undefined : callback);
    if (this.#chunked) this.socket.write('\r\n', callback);
  }

  _final(callback) {
    if (this.#chunked) this.socket.write('0\r\n\r\n', callback);
    else callback();
  }
}

async function serve(server, socket) {
  const input = new Input(socket);
  for (;;) {
    const head = await input.until(END_OF_HEAD);
    if (head === undefined) break;
    const parsed = parseHead(head);
    const { headers } = parsed;
    const request = Object.assign(Readable.from(bodyOf(input, headers), { objectMode: false }), parsed, { socket, connection: socket, complete: true, setTimeout: () => request });
    if (headers.upgrade && server.listenerCount('upgrade')) {
      const rest = input.takeRest();
      server.emit('upgrade', request, socket, rest);
      return;
    }
    const response = new ServerResponse(request);
    const finished = new Promise((resolve) => { response.once('finish', resolve).once('close', resolve); });
    server.emit('request', request, response);
    await finished;
    if (!response.shouldKeepAlive) break;
    if (!request.readableEnded) await new Promise((resolve) => { request.once('close', resolve).once('end', resolve).resume(); });
  }
  socket.end();
}

export const createHttpServer = (net) => class Server extends net.Server {
  timeout = 0;
  keepAliveTimeout = 5000;
  headersTimeout = 60_000;
  requestTimeout = 300_000;

  constructor(options, listener = options) {
    super();
    if (typeof listener === 'function') this.on('request', listener);
    this.on('connection', (socket) => {
      socket.on('error', () => {});
      serve(this, socket).catch((error) => {
        if (!this.emit('clientError', error, socket)) socket.destroy();
      });
    });
  }

  setTimeout = () => this;
  closeAllConnections() {}
  closeIdleConnections() {}
};
