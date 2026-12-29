import { Activity } from './activity.js';
import { Buffer } from './buffer.js';
import { Bridge } from './bridge.js';
import { asJson } from './child-process.js';
import { createFetch } from './http.js';
import { Listings } from './listings.js';
import { Loader } from './loader.js';
import { loadWebAssembly } from './native.js';
import { createModuleModule, createModules } from './modules.js';
import { completeMessagePorts } from './ports.js';
import { createProcess } from './process.js';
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

export function createRuntime({ port, env, cwd, pid, argv, execArgv, stdin, parent, hasChannel, thread, program, external }) {
  const activity = new Activity();
  const bridge = new Bridge(port, activity);
  const timers = createTimers(activity);
  const useLinux = () => program && bridge.callSync('useLinux');
  const runtime = { activity, bridge, timers, program, useLinux };
  runtime.process = createProcess({ env, cwd, pid, argv, execArgv, stdin, parent, bridge, activity, program });
  const { process } = runtime;
  const modules = createModules(runtime, { thread, parent });
  runtime.modules = modules;

  const { setTimeout, setInterval, setImmediate, clearTimeout, clearInterval, clearImmediate } = timers;
  const globals = { process, Buffer, setTimeout, setInterval, setImmediate, clearTimeout, clearInterval, clearImmediate, fetch: createFetch(bridge, activity) };
  if (program) {
    completeMessagePorts(activity);
    Object.assign(globals, {
      console: modules.console,
      WebAssembly: trackedLibrary(WebAssembly, ['compile', 'compileStreaming', 'instantiate', 'instantiateStreaming'], activity),
    });
  }
  const bound = new Map();
  const bind = (name, value) => {
    if (typeof value !== 'function' || !/^[a-z]/.test(name)) return value;
    if (!bound.has(value)) bound.set(value, value.bind(globalThis));
    return bound.get(value);
  };
  const global = new Proxy(globalThis, {
    get: (target, name) => {
      if (name in globals) return globals[name];
      if (name === 'global' || name === 'globalThis') return global;
      return bind(name, Reflect.get(target, name));
    },
    has: (target, name) => name in globals || name in target,
    set: (target, name, value) => {
      if (name in globals) globals[name] = value;
      return Reflect.set(target, name, value) || Reflect.defineProperty(target, name, { value, configurable: true, enumerable: true, writable: true });
    },
  });
  runtime.loader = new Loader({ listings: new Listings(bridge), fs: modules.fs, modules, globals: { ...globals, global, globalThis: global }, external, useLinux, loadNative: (filename) => program && loadWebAssembly(runtime.loader, bridge, filename) });
  modules.module = createModuleModule(runtime);
  process.getBuiltinModule = (name) => runtime.loader.builtin(name);
  if (hasChannel) {
    process.connected = true;
    process.send = (message, ...rest) => {
      parent.send(asJson(message));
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
