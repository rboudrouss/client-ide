import THREAD_WORKER from './thread.worker.js?worker&url';
import { readableFrom, writableTo } from './streams.js';

const NativeWorker = globalThis.Worker;

export function startThread({ bridge }, settings, { message, error, exit }) {
  const worker = new NativeWorker(new URL(THREAD_WORKER, import.meta.url), { type: 'module', name: settings.script });
  const host = bridge.openPort();
  const { port1, port2 } = new MessageChannel();
  const [stdin, stdout, stderr] = Array.from({ length: 3 }, () => new TransformStream());
  const writers = { stdout: stdout.writable.getWriter(), stderr: stderr.writable.getWriter() };
  let isRunning = true;

  const terminate = async (code = 1, signal = null) => {
    if (!isRunning) return;
    isRunning = false;
    worker.terminate();
    port1.close();
    for (const writer of Object.values(writers)) writer.close().catch(() => {});
    exit(code, signal);
  };

  port1.onmessage = ({ data }) => {
    if ('exit' in data) terminate(data.exit);
    else if (data.error) error(Object.assign(new Error(data.error.message), data.error));
    else if (data.output) writers[data.output].write(data.bytes).catch(() => {});
    else message(data.message);
  };
  worker.onerror = (event) => {
    event.preventDefault?.();
    error(event.error ?? new Error(event.message));
    terminate(1);
  };
  worker.postMessage({ ...settings, transfer: undefined, host, port: port2, stdin: stdin.readable }, [host, port2, stdin.readable, ...settings.transfer ?? []]);

  return {
    stdin: writableTo(stdin.writable),
    stdout: readableFrom(stdout.readable),
    stderr: readableFrom(stderr.readable),
    postMessage: (sent, transfer = []) => isRunning && port1.postMessage({ message: sent }, transfer),
    terminate,
  };
}
