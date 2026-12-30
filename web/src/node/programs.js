import { errorNamed } from '../machine-files.js';
import { concatenate } from '../network/bytes.js';
import { NodeHost, newVsockPort } from './host.js';
import { parseOptions } from './options.js';
import { SIGNALS, VERSION } from './process.js';
import { databaseLocks } from './sqlite/host.js';
import THREAD_WORKER from './thread.worker.js?worker&url';

const PORT = 0x4e4f44;
const EXEC_PATH = '/opt/wasm/bin/node';
const [HELLO, INPUT, WINDOW, SIGNAL, SPAWNED, ENDED] = [1, 2, 3, 4, 5, 6];
const [OUTPUT, ERRORS, READ_INPUT, RAW_MODE, CATCH, SPAWN, KILL, EXIT, USE_LINUX] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const [INHERITED, IGNORED, CONNECTED] = [0, 1, 2];
const HEADER = 4;
const EMPTY = new Uint8Array();

const uint32 = (...values) => new Uint8Array(new Uint32Array(values).buffer);
const text = (value) => new TextEncoder().encode(`${value}\0`);
const texts = (values) => concatenate(uint32(values.length), ...values.map(text));
const asLines = (env) => Object.entries(env).map(([name, value]) => `${name}=${value}`);

class Fields {
  #bytes;
  #offset = 0;

  constructor(bytes) {
    this.#bytes = bytes;
  }

  uint32() {
    this.#offset += 4;
    return new DataView(this.#bytes.buffer, this.#bytes.byteOffset).getUint32(this.#offset - 4, true);
  }

  text() {
    const end = this.#bytes.indexOf(0, this.#offset);
    const value = new TextDecoder().decode(this.#bytes.subarray(this.#offset, end));
    this.#offset = end + 1;
    return value;
  }

  texts() {
    return Array.from({ length: this.uint32() }, () => this.text());
  }

  rest() {
    return this.#bytes.slice(this.#offset);
  }
}

async function* framesOf(readable) {
  const reader = readable.getReader();
  let received = EMPTY;
  for (;;) {
    while (received.length >= HEADER) {
      const end = HEADER + new Fields(received).uint32();
      if (received.length < end) break;
      yield received.slice(HEADER, end);
      received = received.subarray(end);
    }
    const { done, value } = await reader.read();
    if (done) return;
    received = received.length ? concatenate(received, value) : value;
  }
}

class Input {
  #waiting = [];
  #size = 0;
  #ended = false;
  #isReading = false;
  #wanted;
  #deliver;
  #request;

  constructor(deliver, request) {
    this.#deliver = deliver;
    this.#request = request;
  }

  #update() {
    if (!this.#ended) this.#request(this.#isReading || Boolean(this.#wanted));
  }

  receive(bytes) {
    if (bytes.length) this.#waiting.push(bytes);
    else this.#ended = true;
    this.#size += bytes.length;
    this.#serve();
  }

  #serve() {
    if (this.#wanted) {
      const { size, answer } = this.#wanted;
      if (!this.#ended && (size === undefined || !this.#size)) return;
      const bytes = concatenate(...this.#waiting);
      this.#waiting = bytes.length > size ? [bytes.subarray(size)] : [];
      this.#size = Math.max(0, bytes.length - (size ?? Infinity));
      this.#wanted = undefined;
      this.#update();
      answer(bytes.slice(0, size));
    } else if (this.#isReading) {
      this.#waiting.splice(0).forEach(this.#deliver);
      this.#size = 0;
      if (this.#ended) this.#deliver(EMPTY);
    }
  }

  setReading(isReading) {
    this.#isReading = isReading;
    this.#update();
    this.#serve();
  }

  read(size) {
    return new Promise((answer) => {
      this.#wanted = { size, answer };
      this.#update();
      this.#serve();
    });
  }
}

class Program extends NodeHost {
  #vm;
  #writer;
  #worker;
  #port;
  #input = new Input((bytes) => this.#port.postMessage({ input: bytes }), (isReading) => this.#send(READ_INPUT, uint32(Number(isReading))));
  #children = new Map();
  #nextChild = 1;
  #hasActed = false;

  constructor(vm, files, writable) {
    super(vm, files, {
      spawn: (file, args, options) => this.#spawn(file, args, options),
      exec: (file, args, options) => this.#exec(file, args, options),
    });
    this.#vm = vm;
    this.#writer = writable.getWriter();
  }

  async serve(readable) {
    try {
      for await (const frame of framesOf(readable)) {
        const fields = new Fields(frame);
        const type = fields.uint32();
        if (type === HELLO) await this.#start(fields);
        else if (type === INPUT) this.#input.receive(fields.rest());
        else if (type === WINDOW) {
          const rows = fields.uint32();
          this.#port?.postMessage({ window: { rows, columns: fields.uint32() } });
        } else if (type === SIGNAL) {
          const number = fields.uint32();
          this.#port?.postMessage({ signal: Object.keys(SIGNALS).find((name) => SIGNALS[name] === number) });
        } else if (type === SPAWNED) this.#children.get(fields.uint32())?.started(fields.uint32(), fields.uint32());
        else if (type === ENDED) {
          const id = fields.uint32();
          this.#children.get(id)?.ended(fields.uint32(), fields.uint32());
          this.#children.delete(id);
        }
      }
    } finally {
      this.#stop();
    }
  }

  #stop() {
    this.#worker?.terminate();
    this.dispose();
  }

  #send(type, ...parts) {
    const payload = concatenate(uint32(type), ...parts);
    return this.#writer.write(concatenate(uint32(payload.length), payload)).catch(() => {});
  }

  async #start(fields) {
    const [terminals, rows, columns, pid, ppid] = Array.from({ length: 6 }, () => fields.uint32());
    const cwd = fields.text();
    const args = fields.texts().slice(1);
    const env = Object.fromEntries(fields.texts().map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    const tty = [0, 1, 2].map((fd) => Boolean(terminals & (1 << fd)));
    const options = env.VSCODE_INSPECTOR_OPTIONS ? undefined : parseOptions(args, env.NODE_OPTIONS);
    const readsScript = options && !options.tests.isRunner && options.source === undefined && (options.script === undefined || options.script === '-');
    if (!options || (readsScript && tty[0] && !options.isVersion)) return this.#send(USE_LINUX);
    if (options.isVersion) {
      this.#send(OUTPUT, new TextEncoder().encode(`v${VERSION}\n`));
      return this.#send(EXIT, uint32(0));
    }
    const { port1, port2 } = new MessageChannel();
    this.#port = port1;
    this.#worker = new Worker(new URL(THREAD_WORKER, import.meta.url), { type: 'module', name: options.script ?? 'node' });
    this.#worker.onerror = (event) => {
      this.#send(ERRORS, new TextEncoder().encode(`${event.message ?? 'node could not be loaded'}\n`));
      this.#exit(1);
    };
    const host = this.openPort();
    this.#worker.postMessage({
      script: readsScript ? undefined : options.source ?? options.script,
      evaluated: options.source !== undefined || readsScript, readsScript, isPrinted: options.isPrinted, isModule: options.type === 'module',
      args: options.args, execArgv: options.execArgv, required: options.required, imported: options.imported, conditions: options.conditions, tests: options.tests,
      env, cwd, pid, program: { tty, rows, columns, ppid, execPath: EXEC_PATH }, databaseLocks, host, port: port2,
    }, [host, port2]);
    return undefined;
  }

  receive(message) {
    if (message.output) {
      this.#hasActed = true;
      this.#send(message.output === 'stdout' ? OUTPUT : ERRORS, message.bytes);
    } else if ('exit' in message) this.#exit(message.exit);
    else if ('isReading' in message) this.#input.setReading(message.isReading);
    else if ('isRaw' in message) this.#send(RAW_MODE, uint32(Number(message.isRaw)));
    else if ('caught' in message) this.#send(CATCH, uint32(message.caught, Number(message.isCaught)));
    else if ('kill' in message) this.#send(KILL, uint32(message.pid, message.kill));
  }

  #exit(code) {
    this.#send(EXIT, uint32(code & 0xff));
    this.#stop();
  }

  async $readInput(size) {
    this.#hasActed = true;
    return { result: await this.#input.read(size) };
  }

  async $useLinux() {
    if (this.#hasActed) return {};
    this.#worker.terminate();
    this.#send(USE_LINUX);
    return new Promise(() => {});
  }

  #connect() {
    const port = newVsockPort();
    const { promise, resolve: connected } = Promise.withResolvers();
    const listener = this.#vm.vsock.listen(port, connected);
    return { port, promise, listener };
  }

  async #spawn(file, args, { cwd, env, stdio = [], detached }) {
    this.#hasActed = true;
    const id = this.#nextChild++;
    const modes = Array.from({ length: Math.max(3, stdio.length) }, (_, i) => stdio[i] ?? 'pipe');
    const pipes = modes.map((mode) => (mode === 'pipe' ? this.#connect() : undefined));
    const descriptors = modes.map((mode, i) => (pipes[i] ? [CONNECTED, pipes[i].port] : mode === 'ignore' ? [IGNORED, 0] : [INHERITED, mode]));
    const { promise: started, resolve: hasStarted } = Promise.withResolvers();
    const { promise: ended, resolve: hasEnded } = Promise.withResolvers();
    this.#children.set(id, {
      started: (error, pid) => hasStarted({ error, pid }),
      ended: (signal, code) => hasEnded(signal ? { type: 'signal', signal } : { type: 'exit', code }),
    });
    this.#send(SPAWN, uint32(id, Number(Boolean(detached)), descriptors.length, ...descriptors.flat()), text(cwd), text(file), texts([file, ...args]), texts(asLines(env)));
    const { error, pid } = await started;
    pipes.forEach((pipe) => pipe?.listener.close());
    if (error) {
      this.#children.delete(id);
      throw errorNamed(error, 'spawn', file);
    }
    const [stdin, stdout, stderr] = await Promise.all(pipes.map((pipe) => pipe?.promise));
    return {
      pid,
      stdin: stdin?.writable ?? new WritableStream(),
      stdout: stdout?.readable ?? new Response('').body,
      stderr: stderr?.readable ?? new Response('').body,
      ended,
      kill: (signal) => this.#send(KILL, uint32(pid, SIGNALS[signal] ?? SIGNALS.SIGTERM)),
    };
  }

  async #exec(file, args, { input, timeout, ...options }) {
    const child = await this.#spawn(file, args, options);
    const timer = timeout && setTimeout(() => child.kill('SIGTERM'), timeout);
    const writer = child.stdin.getWriter();
    if (input?.length) writer.write(typeof input === 'string' ? new TextEncoder().encode(input) : input).catch(() => {});
    writer.close().catch(() => {});
    const [stdout, stderr, { code, signal }] = await Promise.all([new Response(child.stdout).bytes(), new Response(child.stderr).bytes(), child.ended]);
    clearTimeout(timer);
    return { stdout, stderr, exitCode: code ?? null, signal: signal ?? null };
  }
}

export async function serveNodePrograms(machine, files) {
  const vm = await machine;
  vm.vsock.listen(PORT, ({ readable, writable }) => new Program(vm, files, writable).serve(readable));
}
