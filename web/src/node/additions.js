import { fileURLToPath } from '@jspm/core/nodelibs/url';
import constants from './constants.json';
import { globFiles, matchesGlob } from './glob.js';
import { parseArgs } from './parse-args.js';
import { SIGNALS } from './process.js';
import { createSerialization } from './serialization.js';

const names = (text) => text.trim().split(/\s+/);
const LACKING = {
  assert: 'Assert',
  buffer: 'transcode resolveObjectURL',
  cluster: 'Worker setupPrimary setupMaster fork disconnect',
  crypto: 'argon2 argon2Sync checkPrime checkPrimeSync generatePrime generatePrimeSync getCipherInfo getCurves generateKeySync setEngine setFips encapsulate decapsulate Certificate ECDH',
  dgram: 'Socket',
  dns: 'lookupService Resolver setServers resolve resolve4 resolve6 resolveAny resolveCaa resolveCname resolveMx resolveNaptr resolveNs resolvePtr resolveSoa resolveSrv resolveTlsa resolveTxt reverse',
  http2: 'getDefaultSettings getPackedSettings getUnpackedSettings performServerHandshake Http2ServerRequest Http2ServerResponse',
  inspector: 'waitForDebugger',
  perf_hooks: 'createHistogram',
  process: 'dlopen execve initgroups setgroups setegid seteuid setgid setuid',
  repl: 'REPLServer',
  stream: 'duplexPair',
  tls: 'getCACertificates setDefaultCACertificates checkServerIdentity SecureContext Server',
  util: 'MIMEType MIMEParams diff transferableAbortSignal transferableAbortController',
  v8: 'getHeapSnapshot writeHeapSnapshot Serializer Deserializer DefaultSerializer DefaultDeserializer queryObjects startCpuProfile startHeapProfile',
  vm: 'measureMemory',
  zlib: 'BrotliCompress BrotliDecompress ZstdCompress ZstdDecompress brotliCompress brotliCompressSync brotliDecompress brotliDecompressSync zstdCompress zstdCompressSync zstdDecompress zstdDecompressSync createBrotliCompress createBrotliDecompress createZstdCompress createZstdDecompress',
};

function isPartOf(expected, actual, isEqual) {
  if (typeof expected !== 'object' || expected === null || typeof actual !== 'object' || actual === null) return isEqual(actual, expected);
  if (Object.getPrototypeOf(expected) !== Object.getPrototypeOf(actual)) return false;
  if (expected instanceof Map) return [...expected].every(([key, value]) => actual.has(key) && isPartOf(value, actual.get(key), isEqual));
  if (expected instanceof Set) return [...expected].every((item) => [...actual].some((other) => isPartOf(item, other, isEqual)));
  if (Array.isArray(expected)) {
    let from = 0;
    return expected.every((item) => {
      while (from < actual.length && !isPartOf(item, actual[from], isEqual)) from++;
      return from++ < actual.length;
    });
  }
  if (![Object.prototype, null].includes(Object.getPrototypeOf(expected))) return isEqual(actual, expected);
  return Reflect.ownKeys(expected).every((key) => key in actual && isPartOf(expected[key], actual[key], isEqual));
}

function parseEnv(text) {
  const values = {};
  const line = /^\s*(?:export\s+)?([\w.-]+)\s*=[ \t]*("(?:\\"|[^"])*"|'[^']*'|`[^`]*`|[^\n#]*)?.*$/gm;
  for (const [, name, given = ''] of text.replaceAll('\r\n', '\n').matchAll(line)) {
    const [quote] = given;
    const value = ['"', "'", '`'].includes(quote) && given.length > 1 ? given.slice(1, -1) : given.trim();
    values[name] = quote === '"' ? value.replaceAll('\\n', '\n') : value;
  }
  return values;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let value = i;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

function crc32(data, before = 0) {
  let crc = ~before;
  for (const byte of typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return ~crc >>> 0;
}

const numberOf = (address) => (address.includes(':')
  ? BigInt(`0x${(([head, tail]) => {
    const [first, last] = [head, tail].map((part) => (part ? part.split(':') : []));
    return tail === undefined ? first : [...first, ...Array(8 - first.length - last.length).fill('0'), ...last];
  })(address.split('::')).map((group) => group.padStart(4, '0')).join('')}`)
  : address.split('.').reduce((sum, part) => sum * 256n + BigInt(part), 0n));

class SocketAddress {
  constructor({ address, family = 'ipv4', port = 0, flowlabel = 0 } = {}) {
    Object.assign(this, { address: address ?? (family === 'ipv6' ? '::' : '127.0.0.1'), family, port, flowlabel });
  }
}

class BlockList {
  #rules = [];
  static isBlockList = (value) => value instanceof BlockList;

  get rules() {
    return this.#rules.map(({ text }) => text);
  }

  #add(text, family, first, last) {
    this.#rules.unshift({ text, family, first, last });
  }

  #read = (address, family = 'ipv4') => (address instanceof SocketAddress ? address : { address, family: family.toLowerCase() });

  addAddress(given, givenFamily) {
    const { address, family } = this.#read(given, givenFamily);
    this.#add(`Address: ${family === 'ipv6' ? 'IPv6' : 'IPv4'} ${address}`, family, numberOf(address), numberOf(address));
  }

  addRange(start, end, givenFamily) {
    const [first, last] = [start, end].map((given) => this.#read(given, givenFamily));
    this.#add(`Range: ${first.family === 'ipv6' ? 'IPv6' : 'IPv4'} ${first.address}-${last.address}`, first.family, numberOf(first.address), numberOf(last.address));
  }

  addSubnet(network, prefix, givenFamily) {
    const { address, family } = this.#read(network, givenFamily);
    const size = 1n << BigInt((family === 'ipv6' ? 128 : 32) - prefix);
    const first = (numberOf(address) / size) * size;
    this.#add(`Subnet: ${family === 'ipv6' ? 'IPv6' : 'IPv4'} ${address}/${prefix}`, family, first, first + size - 1n);
  }

  check(given, givenFamily) {
    const { address, family } = this.#read(given, givenFamily);
    const value = numberOf(address);
    return this.#rules.some((rule) => rule.family === family && rule.first <= value && value <= rule.last);
  }
}

const TOKEN = /^[!#$%&'*+\-.^\w`|~]+$/;
const failure = (code, message) => Object.assign(new TypeError(message), { code });
function validateHeaderName(name) {
  if (!TOKEN.test(name)) throw failure('ERR_INVALID_HTTP_TOKEN', `Header name must be a valid HTTP token ["${name}"]`);
}
function validateHeaderValue(name, value) {
  if (value === undefined) throw failure('ERR_HTTP_INVALID_HEADER_VALUE', `Invalid value "${value}" for header "${name}"`);
  if (/[^\t\x20-\x7e\x80-\xff]/.test(value)) throw failure('ERR_INVALID_CHAR', `Invalid character in header content ["${name}"]`);
}

function completeBuffer(module) {
  const { Buffer } = module;
  const encodings = ['ascii', 'base64', 'base64url', 'latin1', 'hex', 'ucs2', 'utf8'];
  for (const encoding of encodings) {
    Buffer.prototype[`${encoding}Slice`] ??= function (start, end) { return this.toString(encoding, start, end); };
    Buffer.prototype[`${encoding}Write`] ??= function (text, offset, length) { return this.write(text, offset ?? 0, length ?? this.length, encoding); };
  }
  for (const order of ['LE', 'BE']) for (const way of ['read', 'write']) Buffer.prototype[`${way}BigUint64${order}`] ??= Buffer.prototype[`${way}BigUInt64${order}`];
  Buffer.copyBytesFrom ??= (view, offset = 0, length = view.length - offset) => {
    const part = view.subarray(offset, offset + length);
    return Buffer.from(new Uint8Array(part.buffer, part.byteOffset, part.byteLength));
  };
  const decodes = (bytes) => {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return true;
    } catch {
      return false;
    }
  };
  Object.assign(module, { isAscii: (bytes) => new Uint8Array(bytes.buffer ?? bytes, bytes.byteOffset, bytes.byteLength).every((byte) => byte < 0x80), isUtf8: decodes, kStringMaxLength: 2 ** 29 - 24 });
}

const memory = () => 2 ** 31;
const nothing = () => {};

const without = (added, present) => Object.fromEntries(Object.entries(added).filter(([name]) => !(name in present)));

export function completeModules(modules, { activity, process, unavailable }) {
  const { assert, buffer, events, fs, http, net, path, util } = modules;
  completeBuffer(buffer);
  const isEqual = (first, second) => util.isDeepStrictEqual(first, second);
  assert.partialDeepStrictEqual = (actual, expected, message) => {
    if (isPartOf(expected, actual, isEqual)) return;
    if (message instanceof Error) throw message;
    throw new assert.AssertionError({ actual, expected, operator: 'partialDeepStrictEqual', message: message ?? `Expected values to be partially and strictly deep-equal:\n${util.inspect(actual)}\n\nshould contain\n\n${util.inspect(expected)}` });
  };
  modules['assert/strict'].partialDeepStrictEqual = assert.partialDeepStrictEqual;
  Object.assign(util, {
    parseArgs: ({ args = process.argv.slice(process.argv.length > 1 && !process.execArgv.includes('-e') ? 2 : 1), ...config } = {}) => parseArgs({ args: [...args], ...config }),
    parseEnv,
    isPartialDeepStrictEqual: (actual, expected) => isPartOf(expected, actual, isEqual),
    getSystemErrorName: (number) => Object.keys(constants.errno).find((name) => constants.errno[name] === -number),
    getSystemErrorMap: () => new Map(Object.entries(constants.errno).map(([name, number]) => [-number, [name, name]])),
    getSystemErrorMessage: (number) => util.getSystemErrorName(number),
    convertProcessSignalToExitCode: (signal) => 128 + SIGNALS[signal],
    getCallSites: (count = 10) => new Error().stack.split('\n').slice(2, 2 + count).map((line) => /at (?:(\S+) \()?(.*?):(\d+):(\d+)\)?$/.exec(line)).filter(Boolean)
      .map(([, functionName = '', scriptName, lineNumber, column]) => ({ functionName, scriptName, lineNumber: Number(lineNumber), column: Number(column), columnNumber: Number(column) })),
    setTraceSigInt: nothing,
    markPromiseAsHandled: (promise) => { promise.catch(nothing); },
  });
  Object.assign(events, {
    getMaxListeners: (emitter) => emitter.getMaxListeners?.() ?? 0,
    addAbortListener: (signal, listener) => {
      if (signal.aborted) queueMicrotask(() => listener());
      else signal.addEventListener('abort', listener, { once: true });
      return { [Symbol.dispose]: () => signal.removeEventListener('abort', listener) };
    },
    EventEmitterAsyncResource: events.EventEmitter,
    captureRejections: false,
    usingDomains: false,
  });
  Object.assign(modules.stream, { addAbortListener: events.addAbortListener });

  for (const target of [fs, fs.constants, fs.promises.constants]) for (const [name, value] of Object.entries(constants.fs)) target[name] ??= value;
  const link = (existing, created) => {
    const { status } = modules.child_process.spawnSync('ln', [String(existing), String(created)]);
    if (status !== 0) throw Object.assign(new Error(`EEXIST: file already exists, link '${existing}' -> '${created}'`), { code: 'EEXIST', errno: -17, syscall: 'link', path: String(existing), dest: String(created) });
  };
  const later = (run) => (...given) => {
    const callback = given.pop();
    Promise.resolve().then(() => run(...given)).then((result) => callback(null, result), callback);
  };
  const globSync = (patterns, options) => globFiles(fs, path, patterns, options);
  const temporary = (directory) => ({ path: directory, remove: () => fs.rmSync(directory, { recursive: true, force: true }) });
  Object.assign(fs, {
    glob: later(globSync),
    globSync,
    linkSync: link,
    link: later(link),
    lchmod: fs.chmod,
    lchmodSync: fs.chmodSync,
    FileReadStream: fs.ReadStream,
    FileWriteStream: fs.WriteStream,
    openAsBlob: async (file, { type } = {}) => new Blob([await fs.promises.readFile(file)], { type }),
    mkdtempDisposableSync: (prefix) => {
      const made = temporary(fs.mkdtempSync(prefix));
      return { ...made, [Symbol.dispose]: made.remove };
    },
  });
  Object.assign(fs.promises, {
    async* glob(patterns, options) {
      yield* globSync(patterns, options);
    },
    link: async (existing, created) => link(existing, created),
    lchmod: fs.promises.chmod,
    mkdtempDisposable: async (prefix) => {
      const made = temporary(await fs.promises.mkdtemp(prefix));
      const remove = async () => made.remove();
      return { path: made.path, remove, [Symbol.asyncDispose]: remove };
    },
  });

  let defaultFamilySelection = true;
  let familyTimeout = 250;
  Object.assign(net, {
    BlockList, SocketAddress,
    getDefaultAutoSelectFamily: () => defaultFamilySelection,
    setDefaultAutoSelectFamily: (value) => { defaultFamilySelection = value; },
    getDefaultAutoSelectFamilyAttemptTimeout: () => familyTimeout,
    setDefaultAutoSelectFamilyAttemptTimeout: (value) => { familyTimeout = value; },
  });
  for (const library of [http, modules.https]) Object.assign(library, { validateHeaderName, validateHeaderValue, setMaxIdleHTTPParsers: nothing, OutgoingMessage: library.OutgoingMessage ?? http.ServerResponse });
  if (globalThis.WebSocket) Object.assign(http, { WebSocket: globalThis.WebSocket, CloseEvent: globalThis.CloseEvent, MessageEvent: globalThis.MessageEvent });
  Object.assign(modules.http2, { constants: {}, sensitiveHeaders: Symbol('nodejs.http2.sensitiveHeaders') });
  for (const own of new Set([path, path.posix, path.win32])) Object.assign(own, { toNamespacedPath: (given) => given, matchesGlob });
  Object.assign(modules.perf_hooks, Object.fromEntries(['Performance', 'PerformanceEntry', 'PerformanceMark', 'PerformanceMeasure', 'PerformanceObserverEntryList', 'PerformanceResourceTiming'].map((name) => [name, globalThis[name]])), {
    eventLoopUtilization: () => ({ idle: 0, active: performance.now(), utilization: 1 }),
    timerify: (run) => run,
  });
  modules.stream.setDefaultHighWaterMark ??= nothing;
  for (const name of ['ReadableStreamBYOBReader', 'ReadableStreamBYOBRequest', 'ReadableByteStreamController', 'ReadableStreamDefaultController', 'TransformStreamDefaultController', 'WritableStreamDefaultController']) modules['stream/web'][name] = globalThis[name];
  modules['stream/consumers'].bytes = async (readable) => new Uint8Array(await modules['stream/consumers'].arrayBuffer(readable));
  Object.assign(modules.url, { URLPattern: globalThis.URLPattern, fileURLToPathBuffer: (address) => buffer.Buffer.from(fileURLToPath(address)) });
  Object.assign(modules.zlib, without(constants.zlib, modules.zlib), { constants: constants.zlib, crc32 });
  Object.assign(modules.crypto, { getFips: () => 0, fips: false, secureHeapUsed: () => undefined });
  modules.crypto.constants = { ...constants.crypto, ...modules.crypto.constants };
  Object.assign(modules.os.constants, { errno: constants.errno, priority: constants.priority, dlopen: constants.dlopen, signals: constants.signals, UV_UDP_REUSEADDR: 4 });
  Object.assign(modules.v8, createSerialization(buffer.Buffer), {
    getHeapSpaceStatistics: () => [], getHeapCodeStatistics: () => ({}), takeCoverage: nothing, stopCoverage: nothing, setHeapSnapshotNearHeapLimit: nothing, isStringOneByteRepresentation: (text) => /^[\0-\xff]*$/.test(text),
    startupSnapshot: { isBuildingSnapshot: () => false, addSerializeCallback: nothing, addDeserializeCallback: nothing, setDeserializeMainFunction: nothing },
  });
  modules.vm.constants = { USE_MAIN_CONTEXT_DEFAULT_LOADER: Symbol('vm_dynamic_import_main_context_default'), DONT_CONTEXTIFY: Symbol('vm_context_no_contextify') };
  Object.assign(modules.worker_threads, { isInternalThread: false, threadName: '', markAsUncloneable: nothing, isMarkedAsUntransferable: () => false, locks: globalThis.navigator?.locks });
  Object.assign(modules.tls, { DEFAULT_MAX_VERSION: 'TLSv1.3', DEFAULT_ECDH_CURVE: 'auto', DEFAULT_CIPHERS: constants.crypto.defaultCipherList ?? '', getCiphers: () => [] });

  let capturesExceptions = false;
  Object.assign(process, {
    ref: (target) => target?.ref?.(),
    unref: (target) => target?.unref?.(),
    availableMemory: memory,
    constrainedMemory: memory,
    threadCpuUsage: process.cpuUsage,
    debugPort: 9229,
    moduleLoadList: [],
    getActiveResourcesInfo: () => [],
    openStdin: () => process.stdin.resume(),
    sourceMapsEnabled: false,
    setSourceMapsEnabled: (isEnabled) => { process.sourceMapsEnabled = isEnabled; },
    loadEnvFile: (file = '.env') => { for (const [name, value] of Object.entries(parseEnv(fs.readFileSync(file, 'utf8')))) process.env[name] ??= value; },
    hasUncaughtExceptionCaptureCallback: () => capturesExceptions,
    setUncaughtExceptionCaptureCallback: (callback) => {
      process.removeAllListeners('uncaughtException');
      capturesExceptions = Boolean(callback);
      if (callback) process.on('uncaughtException', callback);
    },
    finalization: { register: nothing, registerBeforeExit: nothing, unregister: nothing },
  });
  Object.assign(process.versions, { zlib: '1.3.1', openssl: '3.5.4', unicode: '17.0', icu: '78.1' });

  for (const [name, lacking] of Object.entries(LACKING)) for (const each of names(lacking)) if (modules[name][each] === undefined) modules[name][each] = unavailable(`${name}.${each}`);
  Object.assign(modules['dns/promises'], Object.fromEntries(names(LACKING.dns).map((name) => [name, unavailable(`dns.${name}`)])));
  return modules;
}

export const moduleAdditions = ({ fs, path }, { unavailable }) => ({
  globalPaths: [],
  syncBuiltinESMExports: nothing,
  registerHooks: unavailable('module.registerHooks'),
  constants: { compileCacheStatus: { FAILED: 0, ENABLED: 1, ALREADY_ENABLED: 2, DISABLED: 3 } },
  flushCompileCache: nothing,
  getCompileCacheDir: nothing,
  getSourceMapsSupport: () => ({ enabled: false, nodeModules: false, generatedCode: false }),
  setSourceMapsSupport: nothing,
  wrapper: ['(function (exports, require, module, __filename, __dirname) { ', '\n});'],
  wrap: (source) => `(function (exports, require, module, __filename, __dirname) { ${source}\n});`,
  findPackageJSON(specifier, base) {
    const start = base === undefined ? specifier : base;
    const from = String(start).startsWith('file:') ? fileURLToPath(String(start)) : String(start);
    for (let directory = base === undefined ? from : path.dirname(from); ; directory = path.dirname(directory)) {
      const file = base === undefined || String(specifier).startsWith('.') ? path.join(directory, 'package.json') : path.join(directory, 'node_modules', String(specifier), 'package.json');
      if (fs.existsSync(file)) return file;
      if (directory === '/') return undefined;
    }
  },
});
