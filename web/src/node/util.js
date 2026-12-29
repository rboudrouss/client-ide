import util from '@jspm/core/nodelibs/util';
import assert from '@jspm/core/nodelibs/assert';
import { format, formatWithOptions, inspect, stripVTControlCharacters } from 'node-inspect-extracted';

const CUSTOM = Symbol.for('nodejs.util.promisify.custom');
const TYPED_ARRAYS = ['Uint8Array', 'Uint8ClampedArray', 'Uint16Array', 'Uint32Array', 'Int8Array', 'Int16Array', 'Int32Array', 'Float16Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array'];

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
  isModuleNamespaceObject: isInstance('Module'),
  isCryptoKey: isInstance('CryptoKey'),
  isKeyObject: () => false,
  isProxy: () => false,
  isExternal: () => false,
};

export const styleText = (styles, text) => [styles].flat().reduceRight((styled, style) => {
  const [start, end] = inspect.colors[style] ?? [0, 0];
  return `\u001b[${start}m${styled}\u001b[${end}m`;
}, text);

export const withoutOwnFrames = (stack = '') => stack.split('\n').filter((line) => !line.includes(globalThis.location.origin)).join('\n');

const ofProgram = (frame) => !String(frame).includes(globalThis.location.origin);
const asInNode = (frame) => {
  const filename = frame.getScriptNameOrSourceURL();
  const isEvaluated = frame.isEval() && !frame.getFileName();
  const answers = {
    getFileName: () => filename,
    getFunctionName: () => (frame.getFunctionName() === 'eval' ? null : frame.getFunctionName()),
    isEval: () => frame.isEval() && !isEvaluated,
    getEvalOrigin: () => (isEvaluated ? undefined : frame.getEvalOrigin()),
    toString: () => String(frame).replace(/^((?:async )?(?:new )?(?:Object\.)?)eval \(/, '$1<anonymous> ('),
  };
  return new Proxy(frame, { get: (target, name) => answers[name] ?? (typeof target[name] === 'function' ? target[name].bind(target) : target[name]) });
};

function stackOf(error, frames) {
  return [Error.prototype.toString.call(error), ...frames.map((frame) => `    at ${frame}`)].join('\n');
}

export function hideOwnFrames() {
  const originals = new WeakMap();
  const hiding = (prepare) => {
    if (typeof prepare !== 'function' || originals.has(prepare)) return prepare;
    const prepared = (error, frames) => prepare.call(Error, error, frames.filter(ofProgram).map(asInNode));
    originals.set(prepared, prepare);
    return prepared;
  };
  let current = hiding(stackOf);
  Object.defineProperty(Error, 'prepareStackTrace', { configurable: true, get: () => current, set: (prepare) => { current = hiding(prepare ?? stackOf); } });
}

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
  format,
  formatWithOptions,
  inspect,
  isArray: Array.isArray,
  isDeepStrictEqual,
  promisify,
  stripVTControlCharacters,
  styleText,
  toUSVString: (text) => text.toWellFormed(),
  types,
});
