import { Buffer } from './buffer.js';
import EventEmitter from '@jspm/core/nodelibs/events';
import { parseOptions } from './options.js';
import { EXEC_PATH, newPid } from './process.js';
import { startThread } from './thread.js';
import { duplexFrom, readableFrom, writableTo } from './streams.js';

const PROMISIFIED = Symbol.for('nodejs.util.promisify.custom');
const SIGNALS = { 1: 'SIGHUP', 2: 'SIGINT', 3: 'SIGQUIT', 4: 'SIGILL', 6: 'SIGABRT', 7: 'SIGBUS', 8: 'SIGFPE', 9: 'SIGKILL', 11: 'SIGSEGV', 13: 'SIGPIPE', 14: 'SIGALRM', 15: 'SIGTERM' };
const signalName = (signal = 'SIGTERM') => SIGNALS[signal] ?? signal;
const environment = (env) => Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined).map(([name, value]) => [name, String(value)]));
const asJson = (message) => JSON.parse(JSON.stringify(message));
export const serializerFor = (serialization) => (serialization === 'advanced' ? (message) => message : asJson);
const asPath = (path) => (path instanceof URL || path?.protocol === 'file:' ? decodeURIComponent(path.pathname) : path);

const spawnError = (error, call, file, args) => Object.assign(error, { message: `${call} ${file} ${error.code}`, syscall: `${call} ${file}`, path: file, spawnargs: args });

function normalize(file, args, options) {
  if (!Array.isArray(args)) return normalize(file, [], args ?? options);
  const { shell } = options ?? {};
  return shell
    ? { file: typeof shell === 'string' ? shell : '/bin/sh', args: ['-c', [file, ...args].join(' ')], options }
    : { file: String(asPath(file)), args: args.map(String), options: options ?? {} };
}

export function createChildProcess(runtime) {
  const { activity, bridge, process, program } = runtime;
  const { setTimeout, clearTimeout } = runtime.timers;
  const guestOptions = ({ cwd, env = process.env, detached, stdio }) => ({ cwd: asPath(cwd) ?? process.cwd(), env: environment(env), detached, stdio: program && descriptors(stdio).slice(0, 3), pipes: Array.isArray(stdio) ? stdio.slice(3).length : 0 });
  const descriptors = (stdio = 'pipe') => (Array.isArray(stdio) ? stdio : [stdio, stdio, stdio]).map((mode, i) => {
    if (mode === 'inherit') return i;
    if (mode === 'ignore') return mode;
    const fd = typeof mode === 'number' ? mode : mode?.fd;
    return fd <= 2 ? fd : 'pipe';
  });
  const isShared = (mode, i) => program && descriptors(mode)[i] !== 'pipe';

  class ChildProcess extends EventEmitter {
    exitCode = null;
    signalCode = null;
    killed = false;
    connected = false;
    stdin = null;
    stdout = null;
    stderr = null;
    #hasEnded = false;
    #release = activity.hold();
    ref() {
      this.#release();
      if (!this.#hasEnded) this.#release = activity.hold();
    }

    unref() {
      this.#release();
    }

    _attach({ stdin, stdout, stderr }, stdio) {
      const modes = Array.isArray(stdio) ? stdio : [stdio, stdio, stdio];
      const isPiped = (mode) => !mode || mode === 'pipe' || mode === 'overlapped';
      if (isPiped(modes[0])) this.stdin = stdin;
      else if (typeof modes[0]?.pipe === 'function' && !(this instanceof GuestProcess && isShared(stdio, 0))) modes[0].pipe(stdin);
      else stdin.end();
      for (const [name, stream, mode, fd] of [['stdout', stdout, modes[1], 1], ['stderr', stderr, modes[2], 2]]) {
        if (this instanceof GuestProcess && isShared(modes, fd)) stream.resume();
        else if (isPiped(mode)) this[name] = stream;
        else if (mode === 'inherit' || mode === process[name]) stream.pipe(process[name], { end: false });
        else if (mode?.write) stream.pipe(mode);
        else if (typeof mode === 'number') stream.on('data', (chunk) => runtime.modules.fs.writeSync(mode, chunk));
        else stream.resume();
      }
      this.stdio = [this.stdin, this.stdout, this.stderr];
    }

    _ended(code, signal) {
      Object.assign(this, { exitCode: code, signalCode: signal });
      this.#hasEnded = true;
      this.#release();
      this.emit('exit', code, signal);
      this._closeWithOutputs(code, signal);
    }

    _closeWithOutputs(code, signal) {
      const open = [this.stdout, this.stderr].filter((stream) => stream && !stream.destroyed && !stream.readableEnded);
      let left = open.length;
      const closed = () => { if (--left <= 0) this.emit('close', code, signal); };
      open.forEach((stream) => {
        stream.once('close', closed);
        if (stream.readableFlowing === null && !stream.listenerCount('readable')) stream.resume();
      });
      if (!left) process.nextTick(closed);
    }
  }

  class GuestProcess extends ChildProcess {
    #control = new MessageChannel();

    constructor(file, args, options) {
      super();
      const input = new TransformStream();
      const outputs = { stdout: new TransformStream(), stderr: new TransformStream() };
      this.spawnfile = file;
      this.spawnargs = [file, ...args];
      this._attach({ stdin: writableTo(input.writable), stdout: readableFrom(outputs.stdout.readable, activity), stderr: readableFrom(outputs.stderr.readable, activity) }, options.stdio);
      this.#control.port1.onmessage = ({ data: { type, code, signal } }) => this._ended(type === 'exit' ? code : null, type === 'exit' ? null : signalName(signal ?? 1));
      const key = crypto.randomUUID();
      try {
        this.pid = bridge.callSync('spawn', [key, file, args, guestOptions(options)]);
      } catch (error) {
        this.unref();
        Object.values(outputs).forEach(({ writable }) => writable.close().catch(() => {}));
        process.nextTick(() => {
          this.emit('error', spawnError(error, 'spawn', file, args));
          this._closeWithOutputs(error.errno ?? -1, null);
        });
        return;
      }
      process.nextTick(() => this.emit('spawn'));
      const pipes = Array.isArray(options.stdio) ? options.stdio.slice(3).map(() => ({ input: new TransformStream(), output: new TransformStream() })) : [];
      this.stdio.push(...pipes.map(({ input: { writable }, output: { readable } }) => duplexFrom(readable, writable, activity)));
      this.#attach(key, input, outputs, pipes);
      const abort = () => this.kill();
      if (options.signal?.aborted) abort();
      options.signal?.addEventListener('abort', abort);
    }

    async #attach(key, input, outputs, pipes) {
      const { stdin, stdout, stderr, connections } = await bridge.call('attach', [key, this.#control.port2], [this.#control.port2]);
      input.readable.pipeTo(stdin).catch(() => {});
      stdout.pipeTo(outputs.stdout.writable).catch(() => {});
      stderr.pipeTo(outputs.stderr.writable).catch(() => {});
      connections.forEach(({ readable, writable }, i) => {
        readable.pipeTo(pipes[i].output.writable).catch(() => {});
        pipes[i].input.readable.pipeTo(writable).catch(() => {});
      });
    }

    kill(signal) {
      if (this.exitCode !== null || this.signalCode !== null || this.pid === undefined) return false;
      this.killed = true;
      this.#control.port1.postMessage(signalName(signal));
      return true;
    }
  }

  class NodeProcess extends ChildProcess {
    #thread;
    #serialized;

    constructor(given, options) {
      super();
      const firstArgument = given.findIndex((arg) => !arg.startsWith('-'));
      const { script, source, args, execArgv, required, imported, conditions, tests } = parseOptions(given) ?? { script: given[firstArgument], args: given.slice(firstArgument + 1) };
      this.connected = true;
      this.#serialized = serializerFor(options.serialization);
      this.pid = newPid();
      this.spawnfile = process.execPath;
      this.spawnargs = [process.execPath, ...given];
      this.#thread = startThread(runtime, {
        script: source ?? script, evaluated: source !== undefined, args, execArgv, required, imported, conditions, tests, env: environment(options.env ?? process.env), cwd: asPath(options.cwd) ?? process.cwd(), pid: this.pid, isProcess: true, serialization: options.serialization, program: program && { ...program, tty: descriptors(options.stdio ?? (options.silent ? 'pipe' : 'inherit')).map((fd) => program.tty[fd] ?? false) },
      }, {
        message: (message) => this.emit('message', message),
        error: (error) => console.error(error),
        exit: (code, signal) => { this.connected = false; this._ended(code, signal); },
      });
      this._attach(this.#thread, options.stdio ?? (options.silent ? 'pipe' : 'inherit'));
      process.nextTick(() => this.emit('spawn'));
    }

    send(message, ...rest) {
      const callback = rest.at(-1);
      this.#thread.postMessage(this.#serialized(message));
      if (typeof callback === 'function') process.nextTick(callback, null);
      return true;
    }

    disconnect() {
      this.connected = false;
      this.emit('disconnect');
    }

    kill(signal) {
      if (this.exitCode !== null || this.signalCode !== null) return false;
      this.killed = true;
      this.#thread.terminate(null, signalName(signal));
      return true;
    }
  }

  const spawn = (command, commandArgs, commandOptions) => {
    const { file, args, options } = normalize(command, commandArgs, commandOptions);
    const hasChannel = program && [process.execPath, 'node'].includes(file) && Array.isArray(options.stdio) && options.stdio.includes('ipc');
    if (file !== EXEC_PATH && !hasChannel) return new GuestProcess(file, args, options);
    return new NodeProcess(args, { stdio: 'pipe', ...options });
  };

  const fork = (script, args, options = {}) => (Array.isArray(args)
    ? new NodeProcess([...options.execArgv ?? [], ...script ? [asPath(script)] : [], ...args], options)
    : fork(script, [], args ?? options));

  const failed = (command, { code, signal, stdout, stderr }) => Object.assign(new Error(`Command failed: ${command}\n${stderr}`), { code, signal, killed: false, cmd: command, stdout, stderr });
  const outputs = (chunks, encoding = 'utf8') => {
    const bytes = Buffer.concat(chunks);
    return encoding === 'buffer' || encoding === null ? bytes : bytes.toString(encoding);
  };

  const execFile = (file, ...rest) => {
    const callback = typeof rest.at(-1) === 'function' ? rest.pop() : undefined;
    const [args, options] = Array.isArray(rest[0]) ? [rest[0], rest[1] ?? {}] : [[], rest[0] ?? {}];
    const child = spawn(file, args, { ...options, stdio: 'pipe' });
    const [stdout, stderr] = [[], []];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    const timer = options.timeout && setTimeout(() => child.kill(options.killSignal), options.timeout);
    let done = false;
    const finish = (error, code, signal) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      const result = { code, signal, stdout: outputs(stdout, options.encoding), stderr: outputs(stderr, options.encoding) };
      callback?.(error ?? (code === 0 ? null : failed([file, ...args].join(' '), result)), result.stdout, result.stderr);
    };
    child.on('error', (error) => finish(error));
    child.on('close', (code, signal) => finish(null, code, signal));
    return child;
  };

  const exec = (command, options, callback) => (typeof options === 'function'
    ? exec(command, {}, options)
    : execFile(command, [], { shell: true, ...options }, callback));

  const promised = (run) => (...args) => {
    let child;
    const promise = new Promise((resolve, reject) => {
      child = run(...args, (error, stdout, stderr) => (error ? reject(Object.assign(error, { stdout, stderr })) : resolve({ stdout, stderr })));
    });
    return Object.assign(promise, { child });
  };
  exec[PROMISIFIED] = promised(exec);
  execFile[PROMISIFIED] = promised(execFile);

  const spawnSync = (command, commandArgs, commandOptions) => {
    const { file, args, options } = normalize(command, commandArgs, commandOptions);
    const input = typeof options.input === 'string' ? options.input : options.input && new Uint8Array(options.input);
    try {
      const { exitCode, signal, stdout, stderr } = bridge.callSync('exec', [file, args, { ...guestOptions(options), input, timeout: options.timeout }]);
      const [out, errors] = [stdout, stderr].map((bytes) => outputs([bytes], options.encoding ?? 'buffer'));
      return { pid: 0, status: exitCode, signal: signal ? signalName(signal) : null, stdout: out, stderr: errors, output: [null, out, errors] };
    } catch (error) {
      return { pid: 0, status: null, signal: null, stdout: null, stderr: null, output: null, error: spawnError(error, 'spawnSync', file, args) };
    }
  };

  const execFileSync = (file, ...rest) => {
    const { error, status, signal, stdout, stderr } = spawnSync(file, ...rest);
    if (error) throw error;
    if (program && !rest.at(-1)?.stdio) process.stderr.write(stderr);
    if (status !== 0) throw Object.assign(new Error(`Command failed: ${file}\n${stderr}`), { status, signal, stdout, stderr });
    return stdout;
  };
  const execSync = (command, options) => execFileSync(command, [], { shell: true, ...options });

  return { ChildProcess, exec, execFile, execFileSync, execSync, fork, spawn, spawnSync };
}
