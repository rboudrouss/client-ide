import util from '@jspm/core/nodelibs/util';
import assert from '@jspm/core/nodelibs/assert';

const CUSTOM = Symbol.for('nodejs.util.promisify.custom');
const TYPED_ARRAYS = ['Uint8Array', 'Uint8ClampedArray', 'Uint16Array', 'Uint32Array', 'Int8Array', 'Int16Array', 'Int32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array'];

function promisify(original) {
  if (typeof original !== 'function') throw new TypeError('The "original" argument must be of type function');
  if (original[CUSTOM]) return original[CUSTOM];
  function promised(...args) {
    return new Promise((resolve, reject) => original.call(this, ...args, (error, result) => (error ? reject(error) : resolve(result))));
  }
  Object.setPrototypeOf(promised, Object.getPrototypeOf(original));
  return Object.defineProperties(promised, Object.getOwnPropertyDescriptors(original));
}
promisify.custom = CUSTOM;

const isInstance = (name) => (value) => Object.prototype.toString.call(value) === `[object ${name}]`;
const types = {
  ...util.types,
  ...Object.fromEntries(['Date', 'RegExp', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'GeneratorFunction', 'AsyncFunction', ...TYPED_ARRAYS]
    .map((name) => [`is${name}`, isInstance(name)])),
  isAnyArrayBuffer: (value) => value instanceof ArrayBuffer || value instanceof SharedArrayBuffer,
  isArrayBufferView: ArrayBuffer.isView,
  isNativeError: (value) => value instanceof Error,
  isTypedArray: (value) => ArrayBuffer.isView(value) && !(value instanceof DataView),
  isProxy: () => false,
  isExternal: () => false,
};

const isDeepStrictEqual = (first, second) => {
  try {
    assert.deepStrictEqual(first, second);
    return true;
  } catch {
    return false;
  }
};

export default Object.assign(Object.create(util), util, {
  TextDecoder,
  TextEncoder,
  aborted: (signal) => new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true })),
  debug: util.debuglog,
  formatWithOptions: (_, ...args) => util.format(...args),
  isArray: Array.isArray,
  isDeepStrictEqual,
  promisify,
  stripVTControlCharacters: (text) => text.replace(/\u001b\[[\d;?]*[ -/]*[@-~]/g, ''),
  styleText: (_, text) => text,
  toUSVString: (text) => text.toWellFormed(),
  types,
});
