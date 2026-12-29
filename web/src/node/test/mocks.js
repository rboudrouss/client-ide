const TIMERS = ['setTimeout', 'setInterval', 'setImmediate'];
const DATE = 'Date';
const RealDate = Date;

class MockFunction {
  calls = [];
  #original;
  #implementation;
  #once = new Map();
  #times;
  #undo;

  constructor(original, implementation, { times = Infinity } = {}, undo = () => {}) {
    this.#original = original;
    this.#implementation = implementation;
    this.#times = times;
    this.#undo = undo;
  }

  callCount = () => this.calls.length;
  mockImplementation = (implementation) => { this.#implementation = implementation; };
  mockImplementationOnce = (implementation, onCall = this.calls.length) => { this.#once.set(onCall, implementation); };
  resetCalls = () => { this.calls.length = 0; };
  restore = () => {
    this.#implementation = this.#original;
    this.#once.clear();
    this.#undo();
  };

  next() {
    const position = this.calls.length;
    const implementation = this.#once.get(position) ?? (position < this.#times ? this.#implementation : this.#original);
    this.#once.delete(position);
    return implementation;
  }

  record(target, self, args, run) {
    const call = { arguments: args, error: undefined, result: undefined, stack: new Error(), target, this: self };
    try {
      call.result = run();
      return call.result;
    } catch (error) {
      call.error = error;
      throw error;
    } finally {
      this.calls.push(call);
    }
  }
}

function mocked(original, implementation, options, undo) {
  const mock = new MockFunction(original, implementation, options, undo);
  const proxy = new Proxy(original, {
    apply(_, self, args) {
      const run = mock.next();
      return mock.record(undefined, self, args, () => Reflect.apply(run, self, args));
    },
    construct(target, args, newTarget) {
      const run = mock.next();
      return mock.record(target, undefined, args, () => Reflect.construct(run, args, newTarget === proxy ? run : newTarget));
    },
    get: (target, name, receiver) => (name === 'mock' ? mock : Reflect.get(target, name, receiver)),
  });
  return proxy;
}

function propertyOf(object, name) {
  for (let owner = object; owner; owner = Object.getPrototypeOf(owner)) {
    const property = Object.getOwnPropertyDescriptor(owner, name);
    if (property) return property;
  }
  return undefined;
}

class MockProperty {
  accesses = [];
  #value;
  #once = new Map();

  constructor(value, restore) {
    this.#value = value;
    this.restore = restore;
  }

  accessCount = () => this.accesses.length;
  mockImplementation = (value) => { this.#value = value; };
  mockImplementationOnce = (value, onAccess = this.accesses.length) => { this.#once.set(onAccess, value); };
  resetAccesses = () => { this.accesses.length = 0; };

  access(type, given) {
    const position = this.accesses.length;
    if (type === 'set') this.#value = given;
    const value = this.#once.has(position) ? this.#once.get(position) : this.#value;
    this.#once.delete(position);
    this.accesses.push({ type, value, stack: new Error() });
    return value;
  }
}

class MockTimers {
  #timers;
  #now = 0;
  #waiting = [];
  #count = 0;
  #real;

  constructor(timers) {
    this.#timers = timers;
  }

  enable({ apis = [...TIMERS, DATE], now = 0 } = {}) {
    if (this.#real) throw Object.assign(new Error('Invalid state: MockTimers is already enabled!'), { code: 'ERR_INVALID_STATE' });
    this.#now = Number(now);
    const { clearTimeout, clearInterval, clearImmediate } = this.#timers;
    this.#real = { clearTimeout, clearInterval, clearImmediate, promises: { ...this.#timers.promises } };
    const start = (isRepeated) => (callback, delay = 1, ...args) => this.#start({ callback, delay: Math.max(1, Number(delay) || 1), args, isRepeated });
    const own = { setTimeout: start(false), setInterval: start(true), setImmediate: (callback, ...args) => this.#start({ callback, delay: 0, args }) };
    for (const name of apis.filter((api) => TIMERS.includes(api))) {
      this.#real[name] = this.#timers[name];
      this.#timers[name] = own[name];
      const isImmediate = name === 'setImmediate';
      if (name !== 'setInterval') this.#timers.promises[name] = (...given) => new Promise((resolve) => (isImmediate ? own[name](resolve, given[0]) : own[name](resolve, given[0], given[1])));
    }
    const stop = (real) => (timer) => (this.#waiting.includes(timer) ? this.#stop(timer) : real(timer));
    Object.assign(this.#timers, { clearTimeout: stop(clearTimeout), clearInterval: stop(clearInterval), clearImmediate: stop(clearImmediate) });
    if (apis.includes(DATE)) this.#mockDate();
  }

  #mockDate() {
    const now = () => this.#now;
    globalThis.Date = new Proxy(RealDate, {
      apply: () => new RealDate(now()).toString(),
      construct: (_, args, target) => Reflect.construct(RealDate, args.length ? args : [now()], target),
      get: (target, name, receiver) => (name === 'now' ? now : Reflect.get(target, name, receiver)),
    });
  }

  #start(timer) {
    Object.assign(timer, { order: this.#count++, at: this.#now + timer.delay, ref: () => timer, unref: () => timer, hasRef: () => true, refresh: () => { timer.at = this.#now + timer.delay; return timer; }, close: () => this.#stop(timer), [Symbol.dispose]: () => this.#stop(timer) });
    this.#waiting.push(timer);
    return timer;
  }

  #stop(timer) {
    this.#waiting = this.#waiting.filter((other) => other !== timer);
  }

  #next() {
    return this.#waiting.toSorted((one, other) => one.at - other.at || one.order - other.order)[0];
  }

  #required() {
    if (!this.#real) throw Object.assign(new Error('Invalid state: You should enable MockTimers first by calling the .enable function'), { code: 'ERR_INVALID_STATE' });
  }

  tick = (milliseconds = 1) => {
    this.#required();
    const end = this.#now + milliseconds;
    for (let timer = this.#next(); timer && timer.at <= end; timer = this.#next()) {
      this.#now = timer.at;
      if (timer.isRepeated) timer.at += timer.delay;
      else this.#stop(timer);
      timer.callback(...timer.args);
    }
    this.#now = end;
  };

  runAll = () => {
    this.#required();
    const last = Math.max(this.#now, ...this.#waiting.map(({ at }) => at));
    this.tick(last - this.#now);
  };

  setTime = (now) => {
    this.#required();
    this.#now = Number(now);
  };

  reset = () => {
    if (!this.#real) return;
    const { promises, ...real } = this.#real;
    Object.assign(this.#timers, real);
    Object.assign(this.#timers.promises, promises);
    globalThis.Date = RealDate;
    this.#waiting = [];
    this.#real = undefined;
  };

  [Symbol.dispose]() {
    this.reset();
  }
}

export class MockTracker {
  #mocks = [];
  #unavailable;

  constructor(timers, unavailable) {
    this.timers = new MockTimers(timers);
    this.#unavailable = unavailable;
  }

  #track(made) {
    this.#mocks.push(made.mock);
    return made;
  }

  fn = (original = function () {}, implementation = original, options = undefined) => (typeof implementation === 'function'
    ? this.#track(mocked(original, implementation, options))
    : this.fn(original, original, implementation));

  method = (object, name, implementation, options = {}) => {
    if (implementation !== null && typeof implementation === 'object') return this.method(object, name, undefined, implementation);
    const property = propertyOf(object, name);
    const accessor = options.getter ? 'get' : options.setter ? 'set' : 'value';
    const original = property?.[accessor];
    if (typeof original !== 'function') throw Object.assign(new TypeError(`The argument 'methodName' must be a method. Received ${typeof original}`), { code: 'ERR_INVALID_ARG_VALUE' });
    const own = Object.getOwnPropertyDescriptor(object, name);
    const made = mocked(original, implementation ?? original, options, () => (own ? Object.defineProperty(object, name, own) : delete object[name]));
    Object.defineProperty(object, name, { ...property, configurable: true, [accessor]: made });
    return this.#track(made);
  };

  getter = (object, name, implementation, options) => (typeof implementation === 'object' ? this.getter(object, name, undefined, implementation) : this.method(object, name, implementation, { ...options, getter: true }));
  setter = (object, name, implementation, options) => (typeof implementation === 'object' ? this.setter(object, name, undefined, implementation) : this.method(object, name, implementation, { ...options, setter: true }));

  property = (object, name, ...given) => {
    const own = Object.getOwnPropertyDescriptor(object, name);
    const mock = new MockProperty(given.length ? given[0] : object[name], () => (own ? Object.defineProperty(object, name, own) : delete object[name]));
    Object.defineProperty(object, name, { configurable: true, enumerable: own?.enumerable ?? true, get: () => mock.access('get'), set: (value) => { mock.access('set', value); } });
    this.#mocks.push(mock);
    return new Proxy(object, { get: (target, key, receiver) => (key === 'mock' ? mock : Reflect.get(target, key, receiver)) });
  };

  module = () => this.#unavailable();

  restoreAll = () => this.#mocks.forEach((mock) => mock.restore());
  reset = () => {
    this.restoreAll();
    this.#mocks = [];
    this.timers.reset();
  };
}
