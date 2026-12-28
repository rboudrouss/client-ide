import { createRuntime } from './runtime.js';
import { readableFrom } from './streams.js';

const failure = ({ name, message, stack } = {}) => ({ name, message, stack });

self.onmessage = async ({ data: { script, args, env, cwd, pid, isProcess, evaluated, workerData, threadId, host, port, stdin } }) => {
  self.onmessage = null;
  const parent = {
    send: (message, transfer) => port.postMessage({ message }, transfer),
    exit: (code) => {
      port.postMessage({ exit: code });
      port.close();
    },
    print: (output, bytes) => port.postMessage({ output, bytes }),
  };
  const runtime = await createRuntime({ port: host, env, cwd, pid, argv: [script, ...args], stdin: readableFrom(stdin), parent, thread: isProcess ? undefined : { workerData, threadId } });
  const { process, modules, loader } = runtime;
  const fail = (error) => {
    if (process.emit('uncaughtException', error)) return;
    console.error(error);
    port.postMessage({ error: failure(error) });
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exit(1);
  };
  self.addEventListener('error', (event) => { event.preventDefault(); fail(event.error); });
  self.addEventListener('unhandledrejection', (event) => {
    event.preventDefault();
    if (!process.emit('unhandledRejection', event.reason, event.promise)) fail(event.reason);
  });
  const receiver = isProcess ? process : modules.worker_threads.parentPort;
  port.onmessage = ({ data: { message } }) => receiver.emit('message', message);
  try {
    if (evaluated) loader.evaluate(script);
    else loader.runMain(script);
  } catch (error) {
    fail(error);
  }
};
