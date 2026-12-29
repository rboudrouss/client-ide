import { createSharedAnswer, expectSharedAnswer, waitForSharedAnswer } from './shared-answer.js';

const ERRNO = { EPERM: 1, ENOENT: 2, EIO: 5, EBADF: 9, EACCES: 13, EEXIST: 17, ENOTDIR: 20, EISDIR: 21, EINVAL: 22, ENOTEMPTY: 39, ECONNREFUSED: 111 };

const asError = ({ message, ...properties }) => {
  const error = Object.assign(new Error(message), properties);
  if (properties.code in ERRNO) error.errno = -ERRNO[properties.code];
  return error;
};

const STARTING = new Set(['exec', 'spawn', 'useLinux']);

export class Bridge {
  #port;
  #waiting = new Map();
  #next = 1;
  #shared;
  #activity;
  #hasPosted = false;
  calls = 0;
  onCall;

  constructor(port, activity) {
    this.#activity = activity;
    this.#port = port;
    port.onmessage = ({ data: { id, error, result } }) => {
      const { resolve, reject } = this.#waiting.get(id);
      this.#waiting.delete(id);
      if (error) reject(asError(error));
      else resolve(result);
    };
  }

  post(method, args) {
    this.#hasPosted = true;
    this.call(method, args, [], true).catch(() => {});
  }

  settle() {
    if (this.#hasPosted) this.callSync('settled');
  }

  call(method, args = [], transfer = [], isPosted = undefined) {
    this.calls++;
    this.onCall?.(method);
    const id = this.#next++;
    return this.#activity.track(new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#port.postMessage({ id, method, args, isPosted }, transfer);
    }));
  }

  callSync(method, args = []) {
    if (method === 'settled') this.#hasPosted = false;
    else if (STARTING.has(method)) this.settle();
    this.calls++;
    this.onCall?.(method);
    const shared = this.#shared ??= createSharedAnswer();
    expectSharedAnswer(shared);
    this.#port.postMessage({ shared, method, args });
    const { error, result } = waitForSharedAnswer(shared);
    if (error) throw asError(error);
    return result;
  }

  openPort() {
    const { port1, port2 } = new MessageChannel();
    this.#port.postMessage({ adopted: port1 }, [port1]);
    return port2;
  }

  startWorker(name, settings, transfer) {
    this.settle();
    const { port1, port2 } = new MessageChannel();
    this.#port.postMessage({ worker: { name, settings, control: port1 } }, [port1, ...transfer]);
    return port2;
  }
}
