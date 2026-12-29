import { ENVIRONMENT } from '../environment.js';
import { errorNamed } from '../machine-files.js';
import { answerFromBrowser } from '../network/fetch.js';
import { NpmRegistry } from '../network/npm-registry.js';
import { DatabaseHost, databaseLocks } from './sqlite/host.js';
import { writeSharedAnswer } from './shared-answer.js';
import THREAD_WORKER from './thread.worker.js?worker&url';

const RELAY = '/usr/lib/client-ide/site/programs/relay';
const FIRST_VSOCK_PORT = 0x10000;
const LOOPBACK = /^(localhost|127(\.\d+){3}|\[::1\])$/;
const NEWLINE = 10;
const WEBASSEMBLY_PACKAGES = '/home/user/.cache/client-ide/node';
const INSTALL_WEBASSEMBLY = `
[ -d "$1/node_modules/$2" ] && exit
mkdir -p "$1" && cd "$1" && npm install --prefix . --no-save --no-package-lock --no-audit --no-fund --ignore-scripts --force --cpu=wasm32 "$2@$3"`;
const npmRegistry = new NpmRegistry(answerFromBrowser);
const describe = ({ message, code, syscall, path }) => ({ message, code, syscall, path });

let nextVsockPort = FIRST_VSOCK_PORT;
export const newVsockPort = () => nextVsockPort++;

export class NodeHost {
  #machine;
  #files;
  #processes;
  #watched = new Map();
  #children = new Map();
  #installed = new Map();
  #servers = new Set();
  #inputs = new Set();
  #workers = new Set();
  #posted = new Set();
  #failure;
  #databases;

  constructor(machine, files, processes = machine) {
    this.#machine = machine;
    this.#files = files;
    this.#processes = processes;
    this.#databases = new DatabaseHost(files);
  }

  dispose() {
    this.#databases.dispose();
    for (const stop of this.#watched.values()) stop();
    this.#watched.clear();
    for (const stop of this.#servers) stop();
    for (const input of this.#inputs) input.abort();
    for (const worker of this.#workers) worker.terminate();
    this.#workers.clear();
  }

  openPort() {
    const { port1, port2 } = new MessageChannel();
    this.adopt(port1);
    return port2;
  }

  adopt(port) {
    port.onmessage = async ({ data: { adopted, worker, message, id, shared, method, args, isPosted } }) => {
      if (worker) return this.#startWorker(worker);
      if (message) return this.receive(message);
      if (adopted) return this.adopt(adopted);
      const answer = {};
      let transfer = [];
      try {
        const answering = this.#answer(method, args);
        if (isPosted) this.#follow(answering);
        const { result, streams = [] } = await answering;
        answer.result = result;
        transfer = streams;
      } catch (error) {
        answer.error = describe(error);
      }
      return shared ? writeSharedAnswer(shared, answer) : port.postMessage({ id, ...answer }, transfer);
    };
  }

  #startWorker({ name, settings, control }) {
    const { host, port, stdin, transfer = [] } = settings;
    const worker = new Worker(new URL(THREAD_WORKER, import.meta.url), { type: 'module', name });
    this.#workers.add(worker);
    worker.onerror = (event) => {
      event.preventDefault();
      control.postMessage(event.message);
    };
    control.onmessage = () => {
      this.#workers.delete(worker);
      worker.terminate();
      control.close();
    };
    worker.postMessage({ ...settings, databaseLocks }, [host, port, stdin, ...transfer]);
  }

  async #answer(method, args) {
    return this[`$${method}`] ? this[`$${method}`](...args) : { result: await this.#files[method](...args) };
  }

  #follow(answering) {
    const settled = answering.catch((error) => { this.#failure ??= error; }).then(() => this.#posted.delete(settled));
    this.#posted.add(settled);
  }

  async $settled() {
    await Promise.all(this.#posted);
    const failure = this.#failure;
    this.#failure = undefined;
    if (failure) throw failure;
    return {};
  }

  async $pid() {
    return { result: await this.#files.pid };
  }

  $databaseOpen = async (path, isCreated) => ({ result: await this.#databases.open(path, isCreated) });
  $databaseSnapshot = async (path) => ({ result: await this.#databases.snapshot(path) });
  $databaseCommit = async (path, size, isShorter, parts) => ({ result: await this.#databases.commit(path, size, isShorter, parts) });
  $databaseClose = async (path, seat) => ({ result: await this.#databases.close(path, seat) });
  $databaseLocks = async () => ({ result: databaseLocks });

  async $watch(id, path, port) {
    this.#watched.set(id, await this.#files.watch(path, (event) => port.postMessage(event)));
    return {};
  }

  async $unwatch(id) {
    this.#watched.get(id)?.();
    this.#watched.delete(id);
    return {};
  }

  async $exec(file, args, options) {
    const processes = await this.#processes;
    return { result: await processes.exec(file, args, { ...options, encoding: 'buffer' }) };
  }

  async #connectionFrom(vsockPort) {
    const vm = await this.#machine;
    return new Promise((resolve) => {
      const listener = vm.vsock.listen(vsockPort, (connection) => {
        listener.close();
        resolve(connection);
      });
    });
  }

  async $webAssemblyPackage(name, version) {
    const directory = `${WEBASSEMBLY_PACKAGES}/${name}@${version}`;
    const wanted = this.#installed.get(directory) ?? this.#installWebAssembly(directory, name, version);
    this.#installed.set(directory, wanted);
    return { result: await wanted ? `${directory}/node_modules/${name}` : undefined };
  }

  async #installWebAssembly(directory, name, version) {
    const vm = await this.#machine;
    const { exitCode } = await vm.exec('sh', ['-c', INSTALL_WEBASSEMBLY, 'sh', directory, name, version], { cwd: '/', env: ENVIRONMENT });
    return exitCode === 0;
  }

  async $spawn(key, file, args, { pipes = 0, ...options }) {
    const processes = await this.#processes;
    const ports = Array.from({ length: pipes }, newVsockPort);
    const connections = Promise.all(ports.map((port) => this.#connectionFrom(port)));
    const [program, ...rest] = pipes ? [RELAY, 'run', ports.join(','), file, ...args] : [file, ...args];
    const child = await processes.spawn(program, rest, { ...options, pty: false });
    this.#children.set(key, { ...child, kill: (signal) => child.kill(signal), connections });
    return { result: child.pid };
  }

  async $attach(key, port) {
    const child = this.#children.get(key);
    this.#children.delete(key);
    port.onmessage = ({ data: signal }) => child.kill(signal);
    const input = new AbortController();
    this.#inputs.add(input);
    child.ended.then(({ type, code, signal }) => {
      this.#inputs.delete(input);
      port.postMessage({ type, code, signal });
    });
    const { stdout, stderr } = child;
    const { readable: written, writable: stdin } = new TransformStream();
    written.pipeTo(child.stdin, { signal: input.signal, preventAbort: true }).catch(() => child.stdin.close()).catch(() => {});
    const connections = (await child.connections).map(({ readable, writable }) => ({ readable, writable }));
    return { result: { stdin, stdout, stderr, connections }, streams: [stdin, stdout, stderr, ...connections.flatMap(({ readable, writable }) => [readable, writable])] };
  }

  async $connect(port) {
    const vm = await this.#machine;
    const { readable, writable } = await vm.connect(port);
    return { result: { readable, writable }, streams: [readable, writable] };
  }

  async #relay(args, syscall) {
    const vm = await this.#machine;
    const { stdin, stdout, stderr } = await vm.spawn(RELAY, args.map(String), { pty: false });
    stderr.cancel();
    const reader = stdout.getReader();
    let text = '';
    let rest;
    while (!rest) {
      const { done, value } = await reader.read();
      if (done) throw errorNamed(5, syscall, args[1]);
      const end = value.indexOf(NEWLINE);
      text += new TextDecoder().decode(end < 0 ? value : value.subarray(0, end));
      if (end >= 0) rest = value.slice(end + 1);
    }
    if (text.startsWith('!')) throw errorNamed(Number(text.slice(1)), syscall, args[1]);
    const readable = new ReadableStream({
      start: (controller) => rest.length && controller.enqueue(rest),
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: () => reader.cancel(),
    });
    return { answer: Number(text), readable, writable: stdin };
  }

  async $connectPath(path) {
    const { readable, writable } = await this.#relay(['connect', path], 'connect');
    return { result: { readable, writable }, streams: [readable, writable] };
  }

  async $listen({ path, host, port }, connections) {
    const vm = await this.#machine;
    const vsockPort = newVsockPort();
    const listener = vm.vsock.listen(vsockPort, ({ readable, writable }) => connections.postMessage({ readable, writable }, [readable, writable]));
    try {
      const { answer, writable } = await this.#relay(['listen', ...path ? [path] : [host, port], vsockPort], 'listen');
      const stop = () => {
        this.#servers.delete(stop);
        writable.close().catch(() => {});
        listener.close();
      };
      this.#servers.add(stop);
      connections.onmessage = stop;
      return { result: answer };
    } catch (error) {
      listener.close();
      throw error;
    }
  }

  async $fetch(url, { method, headers, body }) {
    const request = { method, headers: new Headers(headers), body: body?.length ? body : undefined };
    const response = LOOPBACK.test(new URL(url).hostname)
      ? await (await this.#machine).fetch(url, request)
      : npmRegistry.answers(url, request) ? await npmRegistry.answer(url, request) : await answerFromBrowser({ url, ...request });
    const { status, statusText, body: content } = response;
    return { result: { status, statusText, headers: [...response.headers], body: content }, streams: content ? [content] : [] };
  }
}
