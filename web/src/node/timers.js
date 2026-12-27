class Timeout {
  #start;
  #stop;
  #id;

  constructor(start, stop) {
    this.#start = start;
    this.#stop = stop;
    this.#id = start();
  }

  refresh() {
    this.#stop(this.#id);
    this.#id = this.#start();
    return this;
  }

  close = () => this.#stop(this.#id);
  ref = () => this;
  unref = () => this;
  hasRef = () => true;
  [Symbol.toPrimitive] = () => this.#id;
  [Symbol.dispose] = () => this.close();
}

const scheduling = (start, stop) => (callback, delay, ...args) => new Timeout(() => start(callback, delay, ...args), stop);
const native = { setTimeout: setTimeout.bind(globalThis), setInterval: setInterval.bind(globalThis), clearTimeout: clearTimeout.bind(globalThis), clearInterval: clearInterval.bind(globalThis) };
const stopping = (stop) => (timer) => (timer instanceof Timeout ? timer.close() : stop(timer));

const immediates = new Map();
const { port1, port2 } = new MessageChannel();
let nextImmediate = 1;
port1.onmessage = ({ data }) => {
  const callback = immediates.get(data);
  immediates.delete(data);
  callback?.();
};
const immediate = (callback, ...args) => {
  const id = nextImmediate++;
  immediates.set(id, () => callback(...args));
  port2.postMessage(id);
  return id;
};

export const timers = {
  setTimeout: scheduling(native.setTimeout, native.clearTimeout),
  setInterval: scheduling(native.setInterval, native.clearInterval),
  setImmediate: (...args) => new Timeout(() => immediate(...args), (id) => immediates.delete(id)),
  clearTimeout: stopping(native.clearTimeout),
  clearInterval: stopping(native.clearInterval),
  clearImmediate: stopping((id) => immediates.delete(id)),
};

const promises = {
  setTimeout: (delay, value) => new Promise((resolve) => native.setTimeout(resolve, delay, value)),
  setImmediate: (value) => new Promise((resolve) => immediate(resolve, value)),
  async* setInterval(delay, value) {
    for (;;) yield promises.setTimeout(delay, value);
  },
  scheduler: { wait: (delay) => promises.setTimeout(delay), yield: () => promises.setImmediate() },
};
const custom = Symbol.for('nodejs.util.promisify.custom');
timers.setTimeout[custom] = promises.setTimeout;
timers.setImmediate[custom] = promises.setImmediate;
timers.promises = promises;
