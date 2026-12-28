import EventEmitter from '@jspm/core/nodelibs/events';
import { Writable } from '@jspm/core/nodelibs/stream';

export const EXEC_PATH = '/usr/lib/client-ide/node';
const VERSION = '24.13.0';
const FIRST_PAGE_PID = 1_000_000;
let nextPid = FIRST_PAGE_PID + Math.floor(Math.random() * 1_000_000);
export const newPid = () => nextPid++;
const started = performance.now();

const outputTo = (fd, print) => Object.assign(new Writable({
  decodeStrings: true,
  write: (chunk, _, callback) => {
    print(new Uint8Array(chunk));
    callback();
  },
}), { fd, isTTY: false, columns: 80, _type: 'pipe' });

export class ExitSignal extends Error {}

export function createProcess({ env, cwd, pid = newPid(), argv, stdin, parent, bridge }) {
  let directory = cwd;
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
    ppid: 0,
    env,
    argv: [EXEC_PATH, ...argv ?? []],
    argv0: 'node',
    execArgv: [],
    execPath: EXEC_PATH,
    exitCode: undefined,
    version: `v${VERSION}`,
    versions: { node: VERSION, v8: '13.6', uv: '1.51.0', modules: '137' },
    release: { name: 'node', lts: 'Krypton' },
    config: { variables: {}, target_defaults: {} },
    features: {},
    report: {},
    allowedNodeEnvironmentFlags: new Set(),
    stdin: stdin ?? Object.assign(new Writable(), { isTTY: false }),
    stdout: outputTo(1, print('stdout')),
    stderr: outputTo(2, print('stderr')),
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
    emitWarning: (warning) => console.warn(String(warning)),
    binding: () => ({}),
    abort: () => process.exit(134),
    kill: (target, signal = 'SIGTERM') => {
      if (target >= FIRST_PAGE_PID) {
        if (target === pid && signal !== 0) process.exit(143);
        return true;
      }
      const { exitCode } = bridge.callSync('exec', ['sh', ['-c', `kill -${signal === 0 ? 0 : String(signal).replace(/^SIG/, '')} ${Number(target)}`]]);
      if (exitCode !== 0) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH', errno: -3, syscall: 'kill' });
      return true;
    },
    exit: (code = process.exitCode ?? 0) => {
      process.emit('exit', code);
      if (!parent) throw new ExitSignal('process.exit() was called');
      parent.exit(code);
      for (;;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
    },
    reallyExit: (code) => process.exit(code),
    setUncaughtExceptionCaptureCallback() {},
    getBuiltinModule: undefined,
  });
  return process;
}
