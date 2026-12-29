import { Buffer } from '../buffer.js';
import { later } from '../hashes.js';
import { failure } from './errors.js';

const LARGEST_DRAW = 65536;
const LARGEST_RANGE = 2 ** 48 - 1;

export function randomFillSync(target, offset = 0, size = undefined) {
  const width = target.BYTES_PER_ELEMENT ?? 1;
  const whole = ArrayBuffer.isView(target) ? new Uint8Array(target.buffer, target.byteOffset, target.byteLength) : new Uint8Array(target);
  const part = whole.subarray(offset * width, size === undefined ? undefined : (offset + size) * width);
  for (let start = 0; start < part.length; start += LARGEST_DRAW) {
    const drawn = part.subarray(start, start + LARGEST_DRAW);
    drawn.set(crypto.getRandomValues(new Uint8Array(drawn.length)));
  }
  return target;
}
export const randomFill = later(randomFillSync);

const bytes = (size) => {
  if (typeof size !== 'number') throw failure(TypeError, 'ERR_INVALID_ARG_TYPE', `The "size" argument must be of type number. Received ${size === null ? 'null' : typeof size}`);
  if (!(size >= 0 && size < 2 ** 31)) throw failure(RangeError, 'ERR_OUT_OF_RANGE', `The value of "size" is out of range. It must be >= 0 && <= 2147483647. Received ${size}`);
  return randomFillSync(Buffer.alloc(size));
};
const bytesLater = later(bytes);
export const randomBytes = (size, callback) => (callback ? bytesLater(size, callback) : bytes(size));

function integer(low, high) {
  const range = high - low;
  if (![low, high].every(Number.isSafeInteger)) throw failure(TypeError, 'ERR_INVALID_ARG_TYPE', 'The bounds must be safe integers.');
  if (range <= 0 || range > LARGEST_RANGE) throw failure(RangeError, 'ERR_OUT_OF_RANGE', `The value of "max" is out of range. It must be greater than the value of "min" (${low}). Received ${high}`);
  const limit = LARGEST_RANGE + 1 - ((LARGEST_RANGE + 1) % range);
  let drawn;
  do {
    drawn = bytes(6).readUIntBE(0, 6);
  } while (drawn >= limit);
  return low + (drawn % range);
}
const integerLater = later(integer);
export function randomInt(...given) {
  const callback = typeof given.at(-1) === 'function' ? given.pop() : undefined;
  const bounds = given[1] === undefined ? [0, given[0]] : given;
  return callback ? integerLater(...bounds, callback) : integer(...bounds);
}

export function randomUUIDv7() {
  const drawn = bytes(16);
  drawn.writeUIntBE(Date.now(), 0, 6);
  drawn[6] = 0x70 | (drawn[6] & 0x0f);
  drawn[8] = 0x80 | (drawn[8] & 0x3f);
  return drawn.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}
