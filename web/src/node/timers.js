class Timeout {
  #start;
  #stop;
  #id;
  #activity;
  #release = () => {};
  #isActive = true;
  #isReferenced = true;

  constructor(activity, start, stop) {
    this.#activity = activity;
    this.#start = start;
    this.#stop = stop;
    this.refresh();
  }

  refresh() {
    if (this.#id !== undefined) this.#stop(this.#id);
    this.#isActive = true;
    this.#id = this.#start(() => this.#ended());
    this.#hold();
    return this;
  }

  #hold() {
    this.#release();
    this.#release = this.#isActive && this.#isReferenced ? this.#activity.hold() : () => {};
  }

  #ended() {
    this.#isActive = false;
    this.#release();
  }

  #refer(isReferenced) {
    this.#isReferenced = isReferenced;
    this.#hold();
    return this;
  }

  close = () => {
    this.#stop(this.#id);
    this.#ended();
    return this;
  };

  ref = () => this.#refer(true);
  unref = () => this.#refer(false);
  hasRef = () => this.#isReferenced;
  [Symbol.toPrimitive] = () => this.#id;
  [Symbol.dispose] = () => this.close();
}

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
const startImmediate = (callback) => {
  const id = nextImmediate++;
  immediates.set(id, callback);
  port2.postMessage(id);
  return id;
};
const stopImmediate = (id) => immediates.delete(id);
const custom = Symbol.for('nodejs.util.promisify.custom');

export function createTimers(activity) {
  const once = (start, stop) => (callback, ...args) => new Timeout(activity, (ended) => start(() => {
    ended();
    callback(...args);
  }), stop);
  const timers = {
    setTimeout: (callback, delay, ...args) => once((run) => native.setTimeout(run, delay), native.clearTimeout)(callback, ...args),
    setInterval: (callback, delay, ...args) => new Timeout(activity, () => native.setInterval(callback, delay, ...args), native.clearInterval),
    setImmediate: once(startImmediate, stopImmediate),
    clearTimeout: stopping(native.clearTimeout),
    clearInterval: stopping(native.clearInterval),
    clearImmediate: stopping(stopImmediate),
  };
  const waiting = (start) => (signal, value) => new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = start(() => resolve(value));
    signal?.addEventListener('abort', () => {
      timer.close();
      reject(signal.reason);
    }, { once: true });
  });
  const promises = {
    setTimeout: (delay, value, { signal } = {}) => waiting((run) => timers.setTimeout(run, delay))(signal, value),
    setImmediate: (value, { signal } = {}) => waiting(timers.setImmediate)(signal, value),
    async* setInterval(delay, value) {
      for (;;) yield promises.setTimeout(delay, value);
    },
    scheduler: { wait: (delay) => promises.setTimeout(delay), yield: () => promises.setImmediate() },
  };
  timers.setTimeout[custom] = promises.setTimeout;
  timers.setImmediate[custom] = promises.setImmediate;
  return Object.assign(timers, { promises });
}
