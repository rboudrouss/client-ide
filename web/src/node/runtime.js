import { Buffer } from '@jspm/core/nodelibs/buffer';
import { Bridge } from './bridge.js';
import { asJson } from './child-process.js';
import { createFetch } from './http.js';
import { Loader } from './loader.js';
import { completeModule, createModules } from './modules.js';
import { createProcess } from './process.js';
import { timers } from './timers.js';

export function createRuntime({ port, env, cwd, pid, argv, stdin, parent, thread, external, Worker = globalThis.Worker }) {
  const bridge = new Bridge(port);
  const runtime = { bridge, Worker };
  runtime.process = createProcess({ env, cwd, pid, argv, stdin, parent, bridge });
  const { process } = runtime;
  const modules = createModules(runtime, { thread, parent });
  runtime.modules = modules;

  const { setTimeout, setInterval, setImmediate, clearTimeout, clearInterval, clearImmediate } = timers;
  const globals = { process, Buffer, setTimeout, setInterval, setImmediate, clearTimeout, clearInterval, clearImmediate, fetch: createFetch(bridge) };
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
    set: (target, name, value) => Reflect.set(target, name, value),
  });
  runtime.loader = new Loader({ fs: modules.fs, modules, globals: { ...globals, global, globalThis: global }, external });
  completeModule(modules.module, runtime);
  process.getBuiltinModule = (name) => runtime.loader.builtin(name);
  if (parent && !thread) {
    process.connected = true;
    process.send = (message, ...rest) => {
      parent.send(asJson(message));
      const callback = rest.at(-1);
      if (typeof callback === 'function') process.nextTick(callback, null);
      return true;
    };
    process.disconnect = () => process.emit('disconnect');
  }
  return runtime;
}
