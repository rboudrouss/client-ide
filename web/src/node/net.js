import EventEmitter from '@jspm/core/nodelibs/events';
import { Duplex } from '@jspm/core/nodelibs/stream';
import { readFrom, writeTo } from './streams.js';

const LOOPBACK = /^(localhost|127(\.\d+){3}|::1|0\.0\.0\.0)$/;
const failed = (error, host, port) => Object.assign(error, { address: host, port });
const refused = (host, port) => Object.assign(new Error(`connect ECONNREFUSED ${host}:${port}`), { code: 'ECONNREFUSED', errno: -111, syscall: 'connect', address: host, port });

function targetOf([first, second]) {
  if (typeof first === 'object') return first;
  return typeof first === 'string' && !/^\d+$/.test(first) ? { path: first } : { port: first, host: typeof second === 'string' ? second : undefined };
}

export function createNet(bridge, activity) {
  class Socket extends Duplex {
    connecting = false;
    remoteAddress;
    remotePort;
    #reader;
    #writer;
    #waiting = [];
    #release = () => {};

    constructor({ allowHalfOpen, streams } = {}) {
      super({ allowHalfOpen });
      if (streams) this.#attach(streams);
    }

    #attach({ readable, writable }) {
      this.#release = activity.hold();
      this.#reader = readFrom(readable);
      this.#writer = writeTo(writable);
    }

    connect(...args) {
      const callback = typeof args.at(-1) === 'function' ? args.pop() : undefined;
      const { path, port, host = 'localhost' } = targetOf(args);
      this.connecting = true;
      if (callback) this.once('connect', callback);
      if (path) this.#open(() => bridge.call('connectPath', [path])).catch((error) => this.destroy(error));
      else this.#open(() => bridge.call('connect', [Number(port)]), host, Number(port)).catch(() => this.destroy(refused(host, port)));
      return this;
    }

    async #open(connectStreams, host, port) {
      if (host && !LOOPBACK.test(host)) throw refused(host, port);
      this.#attach(await connectStreams());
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
      this.#release();
      this.#reader?.cancel();
      callback(error);
    }

    setNoDelay = () => this;
    setKeepAlive = () => this;
    setTimeout = () => this;
    ref = () => this;
    unref = () => {
      this.#release();
      return this;
    };
    address = () => ({ address: '127.0.0.1', family: 'IPv4', port: 0 });
  }

  class Server extends EventEmitter {
    listening = false;
    #address = null;
    #connections;
    #release = () => {};

    constructor(options, listener = options) {
      super();
      if (typeof listener === 'function') this.on('connection', listener);
    }

    listen(...args) {
      const callback = typeof args.at(-1) === 'function' ? args.pop() : undefined;
      const { path, port = 0, host } = targetOf(args);
      const address = !host || host === 'localhost' ? '127.0.0.1' : host;
      if (callback) this.once('listening', callback);
      const { port1, port2 } = new MessageChannel();
      this.#connections = port1;
      port1.onmessage = ({ data: streams }) => this.emit('connection', new Socket({ streams, allowHalfOpen: true }));
      bridge.call('listen', [{ path, port: Number(port), host: address }, port2], [port2]).then((chosen) => {
        this.listening = true;
        this.#release = activity.hold();
        this.#address = path ?? { address, family: 'IPv4', port: chosen };
        this.emit('listening');
      }, (error) => this.emit('error', path ? error : failed(error, address, port)));
      return this;
    }

    close(callback) {
      if (callback) this.once('close', callback);
      this.#connections?.postMessage('close');
      this.#release();
      this.listening = false;
      queueMicrotask(() => this.emit('close'));
      return this;
    }

    address = () => this.#address;
    getConnections = (callback) => callback(null, 0);
    ref = () => this;
    unref = () => {
      this.#release();
      return this;
    };
  }

  const connect = (...args) => new Socket().connect(...args);
  const isIPv4 = (text) => /^\d+(\.\d+){3}$/.test(text);
  const isIPv6 = (text) => /^[\da-f:.]*:[\da-f:.]*$/i.test(text);
  return {
    Server, Socket, Stream: Socket, connect, createConnection: connect, createServer: (...args) => new Server(...args),
    isIPv4, isIPv6, isIP: (text) => (isIPv4(text) ? 4 : isIPv6(text) ? 6 : 0),
  };
}
