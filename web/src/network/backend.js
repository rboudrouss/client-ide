import { createAuthority } from './certificates.js';
import { ConnectionClosed, HttpServer } from './http.js';
import { TlsServer } from './tls.js';

const FIRST_ADDRESS = (198 << 24 | 18 << 16 | 1) >>> 0;
const HIGH_WATER = 1 << 20;

const address = (number) => [24, 16, 8, 0].map((shift) => (number >>> shift) & 0xff).join('.');

class GuestSocket {
  #events;
  #paused = false;
  #resumed = [];
  #closed = false;
  buffered = 0;

  constructor(events, receive, end) {
    this.#events = events;
    this.receive = receive;
    this.endReading = end;
    queueMicrotask(() => events.onConnect());
  }

  get output() {
    return {
      write: async (data) => {
        if (this.#closed) throw new ConnectionClosed('the connection is closed');
        this.#events.onData(data);
        if (this.#paused) await new Promise((resolve) => { this.#resumed.push(resolve); });
      },
      end: () => {
        if (this.#closed) return;
        this.#closed = true;
        this.#events.onEnd();
        this.#events.onClose(null);
      },
    };
  }

  connection() {
    return {
      write: (data) => this.receive(data.slice()),
      end: () => this.endReading(),
      destroy: () => {
        this.#closed = true;
        this.endReading();
        this.#resume();
      },
      pause: () => { this.#paused = true; },
      resume: () => {
        this.#paused = false;
        this.#resume();
      },
      buffered: 0,
    };
  }

  #resume() {
    this.#resumed.splice(0).forEach((resolve) => resolve());
  }
}

function serveHttp(events, scheme, host, answer) {
  let server;
  const socket = new GuestSocket(events, (data) => server.receive(data), () => server.end());
  server = new HttpServer({ scheme, host, output: socket.output, answer });
  return socket.connection();
}

const TLS_HANDSHAKE = 22;

function serveHttps(events, host, authority, answer, log) {
  let server;
  let receive;
  const socket = new GuestSocket(events, (data) => receive(data), () => server?.end());
  const { output } = socket;
  const servePlain = () => {
    server = new HttpServer({ scheme: 'https', host, output, answer });
    return (data) => server.receive(data);
  };
  const serveTls = () => {
    const tls = new TlsServer(authority, { write: (data) => output.write(data).catch(() => {}), end: () => output.end() }, {
      onHost: (name) => { server = new HttpServer({ scheme: 'https', host: name, output: { write: (data) => tls.write(data), end: () => tls.end() }, answer }); },
      onData: (data) => server.receive(data),
      onEnd: () => server?.end(),
      onError: log,
    });
    return (data) => tls.receive(data);
  };
  receive = (data) => {
    receive = data[0] === TLS_HANDSHAKE ? serveTls() : servePlain();
    receive(data);
  };
  return socket.connection();
}

function refuse(events) {
  queueMicrotask(() => events.onClose(new Error('only HTTP and HTTPS leave this machine')));
  return { write() {}, end() {}, destroy() {}, pause() {}, resume() {}, buffered: 0 };
}

export async function createHttpNetwork(answer, { log = () => {} } = {}) {
  const authority = await createAuthority();
  const names = new Map();
  const addresses = new Map();

  const lookup = async (name) => {
    if (!addresses.has(name)) {
      const assigned = address(FIRST_ADDRESS + addresses.size);
      addresses.set(name, assigned);
      names.set(assigned, name);
    }
    return [addresses.get(name)];
  };

  const connect = ({ host, port }, events) => {
    if (port === 80) return serveHttp(events, 'http', names.get(host) ?? host, answer);
    if (port === 443) return serveHttps(events, names.get(host) ?? host, authority, answer, log);
    return refuse(events);
  };

  return { certificate: authority.pem, backend: { lookup, connect } };
}
