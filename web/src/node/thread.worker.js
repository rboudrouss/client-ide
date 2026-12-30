import { resolve } from '@jspm/core/nodelibs/path';
import { createRuntime } from './runtime.js';
import { readableFrom } from './streams.js';
import { withoutOwnFrames } from './util.js';

const NOT_IN_NODE = ['indexedDB', 'caches', 'Worker', 'requestAnimationFrame', 'cancelAnimationFrame', 'scheduler', 'importScripts', 'WorkerGlobalScope', 'DedicatedWorkerGlobalScope'];
for (let owner = self; owner; owner = Object.getPrototypeOf(owner)) NOT_IN_NODE.forEach((name) => delete owner[name]);

const UNSETTLED = 13;
const GRACE = 1000;
const failure = ({ name, message, stack } = {}) => ({ name, message, stack });
const describe = (error) => {
  if (!(error instanceof Error)) return `Uncaught ${error}`;
  const stack = withoutOwnFrames(error.stack);
  return stack.includes(error.message) ? stack : `${error}\n${stack}`;
};

function start(settings) {
  const { script, args, execArgv, env, cwd, pid, isProcess, serialization, evaluated, readsScript, isPrinted, isModule, required = [], imported = [], conditions, tests, workerData, threadId, program, databaseLocks, host, port, stdin } = settings;
  const isMain = !stdin;
  const post = isMain ? (message) => host.postMessage({ message }) : (message, transfer) => port.postMessage(message, transfer);
  const parent = {
    send: (message, transfer) => post({ message }, transfer),
    exit: (code) => post({ exit: code }),
    print: (output, bytes) => post({ output, bytes }),
    ...isMain && {
      readInput: (isReading) => post({ isReading }),
      setRawMode: (isRaw) => post({ isRaw }),
      catchSignal: (signal, isCaught) => post({ caught: signal, isCaught }),
      kill: (target, signal) => post({ kill: signal, pid: target }),
    },
  };
  const runtime = createRuntime({
    port: host, env, cwd, pid, argv: [...evaluated || tests?.isRunner ? [] : [resolve(cwd, script)], ...args], execArgv, tests: { ...tests, required, imported }, conditions, stdin: stdin && readableFrom(stdin), parent, hasChannel: isProcess, serialization, thread: isProcess || isMain ? undefined : { workerData, threadId }, program, databaseLocks,
  });
  const { activity, bridge, process, modules, loader } = runtime;
  const fail = (error) => {
    if (runtime.testing.receive(error)) return;
    if (process.emit('uncaughtException', error, 'uncaughtException')) return;
    if (!program) console.error(error);
    if (!isMain) post({ error: failure(error) });
    if (isMain || isProcess) process.stderr.write(`${describe(error)}\n\nNode.js ${process.version}\n`);
    process.exit(1);
  };
  self.addEventListener('error', (event) => {
    event.preventDefault();
    fail(event.error);
  });
  self.addEventListener('unhandledrejection', (event) => {
    event.preventDefault();
    if (!process.emit('unhandledRejection', event.reason, event.promise)) fail(event.reason);
  });
  const receiver = isProcess ? process : modules.worker_threads.parentPort;
  port.onmessage = ({ data }) => {
    if ('message' in data) receiver.emit('message', data.message);
    else if (data.input) process.stdin.receive(data.input);
    else if (data.signal) process.emit(data.signal, data.signal, modules.os.constants.signals[data.signal]);
    else if (data.window) {
      for (const output of [process.stdout, process.stderr]) if (output.isTTY) Object.assign(output, data.window).emit('resize');
      process.emit('SIGWINCH', 'SIGWINCH', modules.os.constants.signals.SIGWINCH);
    }
  };

  const run = async () => {
    for (const name of required) loader.requireFrom(`${cwd}/noop.js`)(name);
    for (const name of imported) await loader.import(name, cwd);
    if (tests?.isRunner) return runtime.testing.runAll(args);
    if (!evaluated) return loader.runMain(resolve(cwd, script));
    const source = readsScript ? new TextDecoder().decode(bridge.callSync('readInput')) : script;
    if (!isMain || isModule) return loader.evaluate(source, { directory: cwd, isModule });
    const result = await loader.evaluateScript(source, cwd);
    if (isPrinted) modules.console.log(result);
  };
  let isFinished = false;
  run().then(() => {
    isFinished = true;
    runtime.testing.hasLoaded();
  }, (error) => {
    isFinished = true;
    fail(error);
  });
  if (!program) return;

  const { setTimeout } = runtime.timers;
  let hasWaited = false;
  let hasEnded = false;
  activity.start(() => {
    if (!isFinished && !hasWaited) {
      hasWaited = true;
      setTimeout(() => {}, GRACE);
    } else if (!isFinished) {
      process.stderr.write('Warning: Detected unsettled top-level await\n');
      process.exit(UNSETTLED);
    } else if (hasEnded) process.exit();
    else {
      hasEnded = true;
      process.emit('beforeExit', process.exitCode ?? 0);
      activity.hold()();
    }
  });
}

self.onmessage = ({ data }) => {
  self.onmessage = null;
  start(data);
};
