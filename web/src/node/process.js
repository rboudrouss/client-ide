import EventEmitter from '@jspm/core/nodelibs/events';
import { Writable } from '@jspm/core/nodelibs/stream';
import { createInput, createOutput } from './terminal.js';

export const EXEC_PATH = '/usr/lib/client-ide/node';
export const VERSION = '24.13.0';
const FIRST_PAGE_PID = 1_000_000;
let nextPid = FIRST_PAGE_PID + Math.floor(Math.random() * 1_000_000);
export const newPid = () => nextPid++;
const started = performance.now();

export const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGQUIT: 3, SIGILL: 4, SIGTRAP: 5, SIGABRT: 6, SIGBUS: 7, SIGFPE: 8, SIGKILL: 9, SIGUSR1: 10, SIGSEGV: 11, SIGUSR2: 12, SIGPIPE: 13, SIGALRM: 14, SIGTERM: 15, SIGCHLD: 17, SIGCONT: 18, SIGSTOP: 19, SIGWINCH: 28 };
const CATCHABLE = ['SIGHUP', 'SIGINT', 'SIGQUIT', 'SIGUSR1', 'SIGUSR2', 'SIGALRM', 'SIGTERM', 'SIGCONT'];

export class ExitSignal extends Error {}

function settle(bridge) {
  try {
    bridge.settle();
  } catch (error) {
    console.error(error);
  }
}

export function createProcess({ env, cwd, pid = newPid(), argv, execArgv = [], stdin, parent, bridge, activity, program }) {
  const execPath = program?.execPath ?? EXEC_PATH;
  let directory = cwd;
  let isExiting = false;
  const print = (output) => (bytes) => (parent ? parent.print(output, bytes) : console[output === 'stdout' ? 'log' : 'error'](new TextDecoder().decode(bytes).replace(/\n$/, '')));
  const process = Object.defineProperty(new EventEmitter(), Symbol.toStringTag, { value: 'process' });
  const hrtime = (previous = [0, 0]) => {
    const now = performance.now();
    const nanoseconds = Math.round((now % 1000) * 1e6) - previous[1];
    return [Math.floor(now / 1000) - previous[0] - (nanoseconds < 0 ? 1 : 0), nanoseconds < 0 ? nanoseconds + 1e9 : nanoseconds];
  };
  hrtime.bigint = () => BigInt(Math.round(performance.now() * 1e6));
  const memoryUsage = () => ({ rss: 2 ** 28, heapTotal: 2 ** 27, heapUsed: 2 ** 26, external: 0, arrayBuffers: 0 });
  memoryUsage.rss = () => 2 ** 28;

  Object.assign(process, {
    title: 'node',
    platform: 'linux',
    arch: 'arm64',
    pid,
    ppid: program?.ppid ?? 0,
    env,
    argv: [execPath, ...argv ?? []],
    argv0: 'node',
    execArgv,
    execPath,
    exitCode: undefined,
    version: `v${VERSION}`,
    versions: { node: VERSION, v8: '13.6', uv: '1.51.0', modules: '137', napi: '10' },
    release: { name: 'node', lts: 'Krypton' },
    config: { variables: {}, target_defaults: {} },
    features: {},
    report: { getReport: () => ({ header: { nodejsVersion: `v${VERSION}`, arch: 'arm64', platform: 'linux' }, sharedObjects: ['/lib/ld-musl-aarch64.so.1'] }) },
    allowedNodeEnvironmentFlags: new Set(),
    stdin: !stdin && program ? createInput(parent, activity, program) : stdin ?? Object.assign(new Writable(), { isTTY: false }),
    stdout: createOutput(1, print('stdout'), program),
    stderr: createOutput(2, print('stderr'), program),
    cwd: () => directory,
    chdir: (path) => { directory = path; },
    nextTick: (callback, ...args) => queueMicrotask(() => callback(...args)),
    hrtime,
    memoryUsage,
    uptime: () => (performance.now() - started) / 1000,
    cpuUsage: () => ({ user: Math.round(performance.now() * 1000), system: 0 }),
    resourceUsage: () => ({}),
    umask: () => 0o022,
    getuid: () => 1000,
    geteuid: () => 1000,
    getgid: () => 1000,
    getegid: () => 1000,
    getgroups: () => [1000],
    emitWarning: (warning, type) => process.stderr.write(`(node:${pid}) ${typeof warning === 'string' ? `${type?.type ?? type ?? 'Warning'}: ${warning}` : warning}\n`),
    binding: () => ({}),
    abort: () => process.exit(134),
    kill: (target, signal = 'SIGTERM') => {
      if (parent?.kill && target === pid && signal !== 0) {
        const name = typeof signal === 'number' ? Object.keys(SIGNALS).find((known) => SIGNALS[known] === signal) : signal;
        if (process.emit(name, name, SIGNALS[name])) return true;
        parent.kill(pid, SIGNALS[name]);
        for (;;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
      }
      if (target === pid && signal !== 0 && !program) process.exit(143);
      if (target >= FIRST_PAGE_PID) return true;
      const { exitCode } = bridge.callSync('exec', ['sh', ['-c', `kill -${signal === 0 ? 0 : String(signal).replace(/^SIG/, '')} ${Number(target)}`]]);
      if (exitCode !== 0) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH', errno: -3, syscall: 'kill' });
      return true;
    },
    exit: (code = process.exitCode ?? 0) => {
      process.exitCode = code;
      if (!isExiting) {
        isExiting = true;
        process.emit('exit', code);
      }
      if (!parent) throw new ExitSignal('process.exit() was called');
      if (program) settle(bridge);
      parent.exit(process.exitCode);
      for (;;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
    },
    reallyExit: (code) => process.exit(code),
    setUncaughtExceptionCaptureCallback() {},
    getBuiltinModule: undefined,
  });
  if (parent?.catchSignal) {
    process.on('newListener', (name) => CATCHABLE.includes(name) && !process.listenerCount(name) && parent.catchSignal(SIGNALS[name], true));
    process.on('removeListener', (name) => CATCHABLE.includes(name) && !process.listenerCount(name) && parent.catchSignal(SIGNALS[name], false));
  }
  return process;
}
