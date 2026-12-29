import { readableFrom, writableTo } from './streams.js';

export function startThread({ bridge }, settings, { message, error, exit }) {
  const host = bridge.openPort();
  const { port1, port2 } = new MessageChannel();
  const [stdin, stdout, stderr] = Array.from({ length: 3 }, () => new TransformStream());
  const writers = { stdout: stdout.writable.getWriter(), stderr: stderr.writable.getWriter() };
  let isRunning = true;

  const terminate = async (code = 1, signal = null) => {
    if (!isRunning) return;
    isRunning = false;
    control.postMessage('terminate');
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
  const control = bridge.startWorker(settings.script, { ...settings, host, port: port2, stdin: stdin.readable }, [host, port2, stdin.readable, ...settings.transfer ?? []]);
  control.onmessage = ({ data }) => {
    error(new Error(data));
    terminate(1);
  };

  return {
    stdin: writableTo(stdin.writable),
    stdout: readableFrom(stdout.readable),
    stderr: readableFrom(stderr.readable),
    postMessage: (sent, transfer = []) => isRunning && port1.postMessage({ message: sent }, transfer),
    terminate,
  };
}
