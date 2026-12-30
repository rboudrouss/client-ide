import { Activity } from './activity.js';
import { Buffer } from './buffer.js';
import { Bridge } from './bridge.js';
import { serializerFor } from './child-process.js';
import { hideOwnFrames } from './util.js';
import { createFetch } from './http.js';
import { Listings } from './listings.js';
import { Loader } from './loader.js';
import { createAddon } from './native.js';
import { createModuleModule, createModules } from './modules.js';
import { completeMessagePorts } from './ports.js';
import { createProcess } from './process.js';
import { createSqlite } from './sqlite/index.js';
import { createTimers } from './timers.js';

const trackedLibrary = (library, names, activity) => {
  const tracked = Object.fromEntries(names.map((name) => [name, activity.tracking(library[name].bind(library))]));
  return new Proxy(library, {
    get(target, name) {
      if (Object.hasOwn(tracked, name)) return tracked[name];
      const value = Reflect.get(target, name);
      return typeof value === 'function' && !value.prototype ? value.bind(target) : value;
    },
  });
};

const TIMERS = ['setTimeout', 'setInterval', 'setImmediate', 'clearTimeout', 'clearInterval', 'clearImmediate'];
const INHERITED = ['queueMicrotask', 'structuredClone', 'atob', 'btoa', 'performance', 'crypto', 'navigator'];
const globalTimers = (timers) => Object.fromEntries(TIMERS.map((name) => [name, Object.defineProperties((...args) => timers[name](...args), Object.getOwnPropertyDescriptors({ name, ...Object.fromEntries(Object.getOwnPropertySymbols(timers[name]).map((symbol) => [symbol, timers[name][symbol]])) }))]));

export function createRuntime({ port, env, cwd, pid, argv, execArgv, stdin, parent, hasChannel, serialization, thread, program, databaseLocks, tests = {}, conditions = [], external }) {
  const activity = new Activity();
  const bridge = new Bridge(port, activity);
  const timers = createTimers(activity);
  const useLinux = () => program && bridge.callSync('useLinux');
  const unavailable = (name) => () => {
    useLinux();
    throw new Error(`${name} is not available in a browser`);
  };
  const runtime = { activity, bridge, timers, tests, program, databaseLocks, useLinux, unavailable };
  runtime.sqlite = createSqlite(runtime);
  runtime.process = createProcess({ env, cwd, pid, argv, execArgv, stdin, parent, bridge, activity, program });
  const { process } = runtime;
  const modules = createModules(runtime, { thread, parent });
  runtime.modules = modules;

  const globals = { process, Buffer, ...globalTimers(timers), fetch: createFetch(bridge, activity) };
  if (program) {
    completeMessagePorts(activity);
    Object.assign(globals, {
      console: modules.console,
      self: undefined,
      location: undefined,
      WebAssembly: trackedLibrary(WebAssembly, ['compile', 'compileStreaming', 'instantiate', 'instantiateStreaming'], activity),
    });
  }
  const bound = new Map();
  const bind = (name, value) => {
    if (typeof value !== 'function' || typeof name !== 'string' || !/^[a-z]/.test(name)) return value;
    if (!bound.has(value)) bound.set(value, value.bind(globalThis));
    return bound.get(value);
  };
  const global = new Proxy(globalThis, {
    get: (target, name) => {
      if (name in globals) return globals[name];
      if (name === 'global' || name === 'globalThis') return global;
      return bind(name, Reflect.get(target, name));
    },
    has: (target, name) => (name in globals ? globals[name] !== undefined : name in target),
    set: (target, name, value) => {
      if (name in globals) globals[name] = value;
      return Reflect.set(target, name, value) || Reflect.defineProperty(target, name, { value, configurable: true, enumerable: true, writable: true });
    },
  });
  const inherited = Object.fromEntries(INHERITED.map((name) => [name, bind(name, globalThis[name])]));
  runtime.loader = new Loader({ listings: new Listings(bridge), fs: modules.fs, modules, globals: { ...inherited, ...globals, global, globalThis: global }, conditions, external, useLinux, loadNative: (filename) => createAddon(runtime, filename) });
  if (program) {
    runtime.loader.replaceConstructors();
    for (const [name, value] of Object.entries({ ...inherited, ...globals, global })) if (value) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    hideOwnFrames();
  }
  modules.module = createModuleModule(runtime);
  process.getBuiltinModule = (name) => runtime.loader.builtin(name);
  if (hasChannel) {
    process.connected = true;
    const serialized = serializerFor(serialization);
    process.send = (message, ...rest) => {
      parent.send(serialized(message));
      const callback = rest.at(-1);
      if (typeof callback === 'function') process.nextTick(callback, null);
      return true;
    };
    let release = () => {};
    const isWaiting = () => process.listenerCount('message') > 0;
    process.on('newListener', (name) => {
      if (name === 'message' && !isWaiting() && process.connected) release = activity.hold();
    });
    process.on('removeListener', (name) => name === 'message' && !isWaiting() && release());
    process.disconnect = () => {
      process.connected = false;
      release();
      process.emit('disconnect');
    };
  }
  return runtime;
}
