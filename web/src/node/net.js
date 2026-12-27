import EventEmitter from '@jspm/core/nodelibs/events';
import { Duplex } from '@jspm/core/nodelibs/stream';
import { readFrom, writeTo } from './streams.js';

const LOOPBACK = /^(localhost|127(\.\d+){3}|::1|0\.0\.0\.0)$/;
const refused = (host, port) => Object.assign(new Error(`connect ECONNREFUSED ${host}:${port}`), { code: 'ECONNREFUSED', errno: -111, syscall: 'connect', address: host, port });

export function createNet(bridge) {
  class Socket extends Duplex {
    connecting = false;
    remoteAddress;
    remotePort;
    #reader;
    #writer;
    #waiting = [];

    constructor(options = {}) {
      super({ allowHalfOpen: options.allowHalfOpen });
    }

    connect(...args) {
      const callback = typeof args.at(-1) === 'function' ? args.pop() : undefined;
      const { port, host = 'localhost' } = typeof args[0] === 'object' ? args[0] : { port: args[0], host: args[1] };
      this.connecting = true;
      if (callback) this.once('connect', callback);
      this.#open(Number(port), host).catch(() => this.destroy(refused(host, port)));
      return this;
    }

    async #open(port, host) {
      if (!LOOPBACK.test(host)) throw refused(host, port);
      const { readable, writable } = await bridge.call('connect', [port]);
      this.#reader = readFrom(readable);
      this.#writer = writeTo(writable);
      Object.assign(this, { connecting: false, remoteAddress: host, remotePort: port });
      this.#waiting.forEach((action) => action());
      this.emit('connect');
      this.emit('ready');
    }

    #whenOpen(action) {
      if (this.#reader) action();
      else this.#waiting.push(action);
    }

    _read(size) {
      this.#whenOpen(() => this.#reader.read.call(this, size));
    }

    _write(chunk, encoding, callback) {
      this.#whenOpen(() => this.#writer.write(chunk, encoding, callback));
    }

    _final(callback) {
      this.#whenOpen(() => this.#writer.final(callback));
    }

    _destroy(error, callback) {
      this.#reader?.cancel();
      callback(error);
    }

    setNoDelay = () => this;
    setKeepAlive = () => this;
    setTimeout = () => this;
    ref = () => this;
    unref = () => this;
    address = () => ({ address: '127.0.0.1', family: 'IPv4', port: 0 });
  }

  class Server extends EventEmitter {
    listening = false;

    listen() {
      queueMicrotask(() => this.emit('error', Object.assign(new Error('listen EACCES: a page cannot listen on a port'), { code: 'EACCES', syscall: 'listen' })));
      return this;
    }

    address = () => null;
    ref = () => this;
    unref = () => this;
    close(callback) {
      callback?.();
      return this;
    }
  }

  const connect = (...args) => new Socket().connect(...args);
  const isIPv4 = (text) => /^\d+(\.\d+){3}$/.test(text);
  const isIPv6 = (text) => /^[\da-f:.]*:[\da-f:.]*$/i.test(text);
  return {
    Server, Socket, Stream: Socket, connect, createConnection: connect, createServer: () => new Server(),
    isIPv4, isIPv6, isIP: (text) => (isIPv4(text) ? 4 : isIPv6(text) ? 6 : 0),
  };
}
