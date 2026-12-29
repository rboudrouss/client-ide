import { Buffer } from './buffer.js';

const contexts = new WeakMap();
const bound = new Map();
const evaluateGlobally = globalThis.eval;
const INTRINSICS = new Set('Object Function Array Number parseFloat parseInt Infinity NaN undefined Boolean String Symbol Date Promise RegExp Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError globalThis JSON Math Intl ArrayBuffer Atomics Uint8Array Int8Array Uint16Array Int16Array Uint32Array Int32Array BigUint64Array BigInt64Array Uint8ClampedArray Float32Array Float64Array Float16Array DataView Map BigInt Set Iterator WeakMap WeakSet Proxy Reflect FinalizationRegistry WeakRef decodeURI decodeURIComponent encodeURI encodeURIComponent escape unescape eval isFinite isNaN console Temporal SuppressedError DisposableStack AsyncDisposableStack SharedArrayBuffer WebAssembly'.split(' '));
const OWN_NAMES = ['$$code', 'eval'];

function inherited(name) {
  if (typeof name === 'string' && !INTRINSICS.has(name)) return undefined;
  const value = globalThis[name];
  if (typeof value !== 'function' || typeof name !== 'string' || !/^[a-z]/.test(name)) return value;
  if (!bound.has(value)) bound.set(value, value.bind(globalThis));
  return bound.get(value);
}

function globalOf(object) {
  if (!contexts.has(object)) {
    const context = new Proxy(object, {
      has: (_, name) => !OWN_NAMES.includes(name),
      get: (target, name, itself) => {
        if (name === Symbol.unscopables) return undefined;
        if (name in target) return target[name];
        return name === 'globalThis' ? itself : inherited(name);
      },
    });
    contexts.set(object, context).set(context, context);
  }
  return contexts.get(object);
}

const named = (options) => (typeof options === 'string' ? options : options?.filename) ?? 'evalmachine.<anonymous>';
const withName = (code, options) => `${code}\n//# sourceURL=${named(options)}`;
const evaluateIn = new Function('$$context', '$$code', 'with ($$context) { return eval($$code); }');
const evaluate = (code, object, options) => {
  const context = globalOf(object);
  return evaluateIn.call(context, context, withName(code, options));
};

export function createContext(object = {}) {
  const context = typeof object === 'symbol' ? {} : object;
  globalOf(context);
  return context;
}

class Script {
  #code;
  #options;

  constructor(code, options) {
    this.#code = code;
    this.#options = options;
  }

  runInThisContext = () => evaluateGlobally(withName(this.#code, this.#options));
  runInContext = (context) => evaluate(this.#code, context, this.#options);
  runInNewContext = (context = {}) => evaluate(this.#code, context, this.#options);
  createCachedData = () => Buffer.alloc(0);
}

export default {
  Script,
  createContext,
  createScript: (code, options) => new Script(code, options),
  isContext: (object) => contexts.has(object),
  compileFunction(code, parameters = [], options = {}) {
    const source = `(function (${parameters.join(', ')}) { ${code}\n})`;
    return options.parsingContext ? evaluate(source, options.parsingContext, options) : evaluateGlobally(withName(source, options));
  },
  runInThisContext: (code, options) => new Script(code, options).runInThisContext(),
  runInContext: evaluate,
  runInNewContext: (code, context = {}, options = undefined) => evaluate(code, context, options),
};
