import { win32 } from '@codingame/monaco-vscode-api/vscode/vs/base/common/path';
import assert from '@jspm/core/nodelibs/assert';
import buffer from '@jspm/core/nodelibs/buffer';
import constants from '@jspm/core/nodelibs/constants';
import cryptoLibrary from '@jspm/core/nodelibs/crypto';
import events, { EventEmitter } from '@jspm/core/nodelibs/events';
import path from '@jspm/core/nodelibs/path';
import punycode from '@jspm/core/nodelibs/punycode';
import querystring from '@jspm/core/nodelibs/querystring';
import streams from '@jspm/core/nodelibs/stream';
import stringDecoder from '@jspm/core/nodelibs/string_decoder';
import url from '@jspm/core/nodelibs/url';
import zlib from '@jspm/core/nodelibs/zlib';
import { Buffer } from './buffer.js';
import { createChildProcess } from './child-process.js';
import { withoutTypes } from './esm.js';
import { createFs } from './fs.js';
import { createHttp } from './http.js';
import { createNet } from './net.js';
import { createConsole } from './console.js';
import { SIGNALS } from './process.js';
import { readableFrom, writableTo } from './streams.js';
import { ReadStream, WriteStream } from './terminal.js';
import { startThread } from './thread.js';
import util, { styleText } from './util.js';
import { createWasi } from './wasi.js';

const HOME = '/home/user';
const extend = (target, additions) => Object.defineProperties(target, Object.getOwnPropertyDescriptors(additions));

const os = {
  EOL: '\n',
  devNull: '/dev/null',
  constants: { signals: SIGNALS, errno: {}, priority: {} },
  arch: () => 'arm64',
  availableParallelism: () => navigator.hardwareConcurrency,
  cpus: () => Array.from({ length: navigator.hardwareConcurrency }, () => ({ model: 'wasm', speed: 1000, times: { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 } })),
  endianness: () => 'LE',
  freemem: () => 2 ** 30,
  getPriority: () => 0,
  homedir: () => HOME,
  hostname: () => 'unkernel',
  loadavg: () => [0, 0, 0],
  machine: () => 'aarch64',
  networkInterfaces: () => ({}),
  platform: () => 'linux',
  release: () => '6.12.0',
  setPriority() {},
  tmpdir: () => '/tmp',
  totalmem: () => 2 ** 31,
  type: () => 'Linux',
  uptime: () => performance.now() / 1000,
  userInfo: () => ({ username: 'user', uid: 1000, gid: 1000, shell: '/bin/bash', homedir: HOME }),
  version: () => 'unkernel',
};

class AsyncLocalStorage {
  #store;

  run(store, callback, ...args) {
    const previous = this.#store;
    this.#store = store;
    const restore = () => { this.#store = previous; };
    try {
      const result = callback(...args);
      if (typeof result?.then === 'function') result.then(restore, restore);
      else restore();
      return result;
    } catch (error) {
      restore();
      throw error;
    }
  }

  exit = (callback, ...args) => this.run(undefined, callback, ...args);
  getStore = () => this.#store;
  enterWith = (store) => { this.#store = store; };
  disable = () => { this.#store = undefined; };
  static bind = (callback) => callback;
  static snapshot = () => (callback, ...args) => callback(...args);
}

class AsyncResource {
  runInAsyncScope = (callback, self, ...args) => callback.apply(self, args);
  bind = (callback) => callback;
  emitDestroy = () => this;
  asyncId = () => 1;
  triggerAsyncId = () => 0;
  static bind = (callback) => callback;
}

const asyncHooks = {
  AsyncLocalStorage, AsyncResource, createHook: () => ({ enable() {}, disable() {} }), executionAsyncId: () => 1, triggerAsyncId: () => 0, executionAsyncResource: () => ({}),
};

const { Stream: stream } = streams;
for (const [name, property] of Object.entries(Object.getOwnPropertyDescriptors(streams))) if (!(name in stream)) Object.defineProperty(stream, name, property);
function toWeb(readable) {
  const chunks = readable[Symbol.asyncIterator]();
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: () => chunks.return?.(),
  });
}
Object.assign(streams.Readable, { fromWeb: readableFrom, toWeb });
streams.Writable.fromWeb = writableTo;
stream.getDefaultHighWaterMark = () => 65536;

const collect = async (readable) => {
  const chunks = [];
  for await (const chunk of readable) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks);
};
const consumers = {
  arrayBuffer: async (readable) => new Uint8Array(await collect(readable)).buffer,
  blob: async (readable) => new Blob([await collect(readable)]),
  buffer: collect,
  json: async (readable) => JSON.parse(await collect(readable)),
  text: async (readable) => String(await collect(readable)),
};

const missingCrypto = ['sign', 'verify', 'scrypt', 'scryptSync', 'hkdf', 'hkdfSync', 'createPrivateKey', 'createPublicKey', 'createSecretKey', 'generateKeyPair', 'generateKeyPairSync', 'generateKey', 'diffieHellman'];
const cryptoModule = Object.assign(Object.create(cryptoLibrary), cryptoLibrary, {
  createHash: (name) => {
    const hash = cryptoLibrary.createHash(name.toLowerCase().replace(/^(sha)-(\d)/, '$1$2'));
    const { digest } = hash;
    hash.digest = (encoding) => (encoding === 'base64url' ? digest.call(hash).toString(encoding) : digest.call(hash, encoding));
    return hash;
  },
  getRandomValues: (array) => crypto.getRandomValues(array),
  hash: (name, data, encoding = 'hex') => cryptoModule.createHash(name).update(data).digest(encoding),
  randomInt: (low, high, callback) => {
    const [from, to] = high === undefined || typeof high === 'function' ? [0, low] : [low, high];
    const value = from + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (to - from));
    const answer = typeof high === 'function' ? high : callback;
    answer?.(null, value);
    return value;
  },
  randomUUID: () => crypto.randomUUID(),
  subtle: crypto.subtle,
  timingSafeEqual: (first, second) => first.length === second.length && first.every((byte, i) => byte === second[i]),
  webcrypto: crypto,
  KeyObject: class KeyObject {},
  X509Certificate: class X509Certificate {},
});

class ReadlineInterface extends EventEmitter {
  #pending = '';
  #closed = false;
  #prompt = '> ';
  #output;

  constructor(options, output) {
    super();
    const { input, output: written = output, prompt = this.#prompt } = options?.input ? options : { input: options };
    Object.assign(this, { input });
    this.#output = written;
    this.#prompt = prompt;
    const decoder = new TextDecoder();
    input.on('data', (chunk) => {
      const lines = (this.#pending + (typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }))).split(/\r?\n/);
      this.#pending = lines.pop();
      lines.forEach((line) => this.emit('line', line));
    });
    input.on('end', () => {
      if (this.#pending) this.emit('line', this.#pending);
      this.close();
    });
  }

  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.emit('close');
  }

  setPrompt = (prompt) => { this.#prompt = prompt; };
  prompt = () => this.#output?.write(this.#prompt);
  question = (text, options, callback = options) => {
    this.#output?.write(text);
    this.once('line', callback);
  };
  write() {}
  pause = () => this;
  resume = () => this;

  async* [Symbol.asyncIterator]() {
    const lines = [];
    let wake = () => {};
    this.on('line', (line) => { lines.push(line); wake(); });
    this.on('close', () => wake());
    while (lines.length || !this.#closed) {
      if (lines.length) yield lines.shift();
      else await new Promise((resolve) => { wake = resolve; });
    }
  }
}

const readline = {
  Interface: ReadlineInterface,
  createInterface: (options, output) => new ReadlineInterface(options, output),
  clearLine: () => true,
  clearScreenDown: () => true,
  cursorTo: () => true,
  moveCursor: () => true,
  emitKeypressEvents() {},
};
readline.promises = readline;

const evaluate = (code, names = {}) => {
  const context = new Proxy(names, { has: () => true, get: (target, name) => (name === Symbol.unscopables ? undefined : name in target ? target[name] : globalThis[name]) });
  return new Function('context', 'code', 'with (context) { return eval(code); }')(context, code);
};
class Script {
  #code;

  constructor(code, options) {
    this.#code = `${code}\n//# sourceURL=${options?.filename ?? options ?? 'evalmachine'}`;
  }

  runInThisContext = () => (0, eval)(this.#code);
  runInContext = (context) => evaluate(this.#code, context);
  runInNewContext = (context) => evaluate(this.#code, context);
  createCachedData = () => Buffer.alloc(0);
}
const vm = {
  Script,
  createContext: (context = {}) => context,
  isContext: () => true,
  compileFunction: (code, names = []) => new Function(...names, code),
  runInThisContext: (code, options) => new Script(code, options).runInThisContext(),
  runInContext: evaluate,
  runInNewContext: evaluate,
};

const channel = { hasSubscribers: false, publish() {}, subscribe() {}, unsubscribe: () => false, bindStore() {}, runStores: (_, callback, self, ...args) => callback.apply(self, args) };
const diagnosticsChannel = {
  channel: () => channel,
  hasSubscribers: () => false,
  subscribe() {},
  unsubscribe: () => false,
  tracingChannel: () => ({ start: channel, end: channel, asyncStart: channel, asyncEnd: channel, error: channel, hasSubscribers: false, traceSync: (callback, _, self, ...args) => callback.apply(self, args), tracePromise: (callback, _, self, ...args) => callback.apply(self, args) }),
};

function createDns() {
  const lookup = (_, options, callback = options) => queueMicrotask(() => (options?.all ? callback(null, [{ address: '127.0.0.1', family: 4 }]) : callback(null, '127.0.0.1', 4)));
  const promises = { lookup: async (_, options) => (options?.all ? [{ address: '127.0.0.1', family: 4 }] : { address: '127.0.0.1', family: 4 }) };
  return { lookup, promises, setDefaultResultOrder() {}, getServers: () => [] };
}

function createWorkerThreads(runtime, thread, parent) {
  let count = 0;

  class Worker extends EventEmitter {
    #thread;
    #release = runtime.activity.hold();
    #hasEnded = false;

    constructor(script, { workerData, eval: evaluated = false, env, argv = [], transferList = [], stdout, stderr } = {}) {
      super();
      this.threadId = ++count;
      const { process } = runtime;
      this.#thread = startThread(runtime, {
        script: script instanceof URL ? decodeURIComponent(script.pathname) : String(script).replace(/^file:\/\//, ''),
        args: argv, env: typeof env === 'object' ? env : process.env, cwd: process.cwd(), evaluated, workerData, threadId: this.threadId, transfer: transferList, program: runtime.program,
      }, {
        message: (message) => this.emit('message', message),
        error: (error) => this.emit('error', error),
        exit: (code) => {
          this.#hasEnded = true;
          this.#release();
          this.emit('exit', code ?? 1);
        },
      });
      Object.assign(this, { stdin: this.#thread.stdin, stdout: this.#thread.stdout, stderr: this.#thread.stderr });
      if (!stdout) this.stdout.pipe(process.stdout, { end: false });
      if (!stderr) this.stderr.pipe(process.stderr, { end: false });
      queueMicrotask(() => this.emit('online'));
    }

    postMessage = (message, transfer) => this.#thread.postMessage(message, Array.isArray(transfer) ? transfer : transfer?.transfer);
    terminate = async () => {
      await this.#thread.terminate(1);
      return 1;
    };
    ref() {
      this.#release();
      if (!this.#hasEnded) this.#release = runtime.activity.hold();
    }
    unref() {
      this.#release();
    }
  }

  const parentPort = thread && Object.assign(new EventEmitter(), {
    postMessage: (message, transfer) => parent.send(message, transfer),
    close: () => release(),
    start() {},
    ref() {},
    unref: () => release(),
  });
  let release = () => {};
  parentPort?.on('newListener', (name) => {
    release();
    if (name === 'message') release = runtime.activity.hold();
  });
  return {
    Worker, parentPort, isMainThread: !thread, threadId: thread?.threadId ?? 0, workerData: thread?.workerData ?? null, resourceLimits: {}, SHARE_ENV: Symbol.for('nodejs.worker_threads.SHARE_ENV'),
    MessageChannel, MessagePort, BroadcastChannel, markAsUntransferable() {}, receiveMessageOnPort: () => undefined, getEnvironmentData: () => undefined, setEnvironmentData() {},
  };
}

function createPath(process) {
  const resolve = (...parts) => path.resolve(process.cwd(), ...parts);
  const own = { ...path, resolve, relative: (from, to) => path.relative(resolve(from), resolve(to)) };
  return Object.assign(own, { posix: own, win32: { ...win32, posix: own } });
}

export function createModules(runtime, { thread, parent }) {
  const { activity, bridge, process, timers } = runtime;
  const unavailable = (name) => () => {
    runtime.useLinux();
    throw new Error(`${name} is not available in a browser`);
  };
  const fs = createFs(runtime);
  const ownPath = createPath(process);
  const ownUtil = Object.assign(Object.create(util), util, {
    styleText: (styles, text, { validateStream = true, stream = process.stdout } = {}) => (validateStream && !(stream.isTTY && !process.env.NO_COLOR) && !process.env.FORCE_COLOR ? text : styleText(styles, text)),
  });
  const net = createNet(bridge, activity);
  const http = createHttp(bridge, 'http:', { net, activity });
  const https = createHttp(bridge, 'https:', { net, activity });

  const modules = {
    assert,
    async_hooks: asyncHooks,
    buffer: Object.assign(Object.create(buffer), buffer, { Blob, File, atob: globalThis.atob.bind(globalThis), btoa: globalThis.btoa.bind(globalThis), constants: { MAX_LENGTH: 2 ** 32, MAX_STRING_LENGTH: 2 ** 29 - 24 } }),
    child_process: createChildProcess(runtime),
    cluster: { isMaster: true, isPrimary: true, isWorker: false },
    console: Object.assign(runtime.program ? createConsole(process.stdout, process.stderr) : Object.create(console), { Console: function Console(stdout, stderr) { return createConsole(stdout.stdout ?? stdout, stdout.stderr ?? stderr); } }),
    constants,
    crypto: Object.assign(Object.create(cryptoModule), cryptoModule, Object.fromEntries(missingCrypto.map((name) => [name, unavailable(`crypto.${name}`)]))),
    dgram: { createSocket: unavailable('dgram') },
    diagnostics_channel: diagnosticsChannel,
    dns: createDns(),
    domain: { create: unavailable('domain') },
    events: extend(events, { EventEmitter, errorMonitor: Symbol('events.errorMonitor'), captureRejectionSymbol: Symbol.for('nodejs.rejection'), setMaxListeners() {}, getEventListeners: (emitter, name) => emitter.listeners?.(name) ?? [] }),
    fs,
    http,
    http2: { connect: unavailable('http2'), constants: {}, createServer: unavailable('http2'), createSecureServer: unavailable('http2') },
    https,
    inspector: { url: () => undefined, open() {}, close() {}, Session: class extends EventEmitter { connect() {} post() {} disconnect() {} } },
    module: undefined,
    net,
    os: { ...os, homedir: () => process.env.HOME ?? HOME, tmpdir: () => process.env.TMPDIR ?? '/tmp' },
    path: ownPath,
    perf_hooks: { performance, PerformanceObserver, monitorEventLoopDelay: () => ({ enable() {}, disable() {}, reset() {}, min: 0, max: 0, mean: 0, percentile: () => 0 }), constants: {} },
    process,
    punycode,
    querystring,
    readline,
    repl: { start: unavailable('repl') },
    stream,
    string_decoder: stringDecoder,
    sys: ownUtil,
    timers,
    tls: { connect: unavailable('tls'), createServer: unavailable('tls'), createSecureContext: () => ({}), rootCertificates: [], TLSSocket: net.Socket, DEFAULT_MIN_VERSION: 'TLSv1.2' },
    trace_events: { createTracing: () => ({ enable() {}, disable() {} }), getEnabledCategories: () => undefined },
    tty: { isatty: (fd) => Boolean(process[['stdin', 'stdout', 'stderr'][fd]]?.isTTY), ReadStream, WriteStream },
    url: Object.assign(Object.create(url), url, { URL, URLSearchParams, domainToASCII: (domain) => new URL(`http://${domain}`).hostname, domainToUnicode: (domain) => domain, urlToHttpOptions: ({ protocol, hostname, port, pathname, search, href }) => ({ protocol, hostname, port, path: `${pathname}${search}`, pathname, search, href }) }),
    util: ownUtil,
    v8: { getHeapStatistics: () => ({ total_heap_size: 2 ** 27, used_heap_size: 2 ** 26, heap_size_limit: 2 ** 31 }), setFlagsFromString() {}, serialize: unavailable('v8.serialize'), deserialize: unavailable('v8.deserialize'), cachedDataVersionTag: () => 0 },
    vm,
    wasi: createWasi(fs, process),
    worker_threads: createWorkerThreads(runtime, thread, parent),
    zlib,
  };
  Object.assign(modules, {
    'assert/strict': assert.strict ?? assert, 'dns/promises': modules.dns.promises, 'fs/promises': fs.promises, 'path/posix': ownPath, 'path/win32': ownPath.win32, 'readline/promises': readline, 'stream/consumers': consumers, 'stream/promises': stream.promises,
    'stream/web': { ReadableStream, WritableStream, TransformStream, ReadableStreamDefaultReader, WritableStreamDefaultWriter, ByteLengthQueuingStrategy, CountQueuingStrategy, TextEncoderStream, TextDecoderStream, CompressionStream, DecompressionStream },
    'timers/promises': timers.promises, 'util/types': util.types,
  });
  return modules;
}

export const createModuleModule = ({ loader, modules }) => Object.assign(loader.Module, {
  builtinModules: Object.keys(modules),
  createRequire: (from) => loader.requireFrom(String(from).startsWith('file:') ? decodeURIComponent(new URL(from).pathname) : String(from)),
  isBuiltin: (name) => Object.hasOwn(modules, name.replace(/^node:/, '')),
  Module: loader.Module,
  stripTypeScriptTypes: withoutTypes,
  enableCompileCache() {},
  findSourceMap: () => undefined,
  register() {},
});
