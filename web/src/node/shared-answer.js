import { concatenate } from '../network/bytes.js';

const HEADER = 8;
const LIMIT = 2 ** 29;
const [WAITING, ANSWERED] = [0, 1];

export const createSharedAnswer = () => new SharedArrayBuffer(64 << 10, { maxByteLength: LIMIT });

export const expectSharedAnswer = (shared) => Atomics.store(new Int32Array(shared, 0, 1), 0, WAITING);

export function writeSharedAnswer(shared, answer) {
  const parts = [];
  let size = 0;
  const text = JSON.stringify(answer, (_, value) => {
    if (!(value instanceof Uint8Array)) return value;
    parts.push(value);
    size += value.length;
    return { $bytes: [size - value.length, size] };
  });
  const description = new TextEncoder().encode(text);
  const bytes = concatenate(description, ...parts);
  if (HEADER + bytes.length > shared.byteLength) shared.grow(HEADER + bytes.length);
  new Uint8Array(shared).set(bytes, HEADER);
  const header = new Int32Array(shared, 0, 2);
  header[1] = description.length;
  Atomics.store(header, 0, ANSWERED);
  Atomics.notify(header, 0);
}

export function waitForSharedAnswer(shared) {
  const header = new Int32Array(shared, 0, 2);
  while (Atomics.load(header, 0) === WAITING) Atomics.wait(header, 0, WAITING);
  const start = HEADER + header[1];
  const text = new TextDecoder().decode(new Uint8Array(shared).slice(HEADER, start));
  return JSON.parse(text, (_, value) => (value?.$bytes ? new Uint8Array(shared).slice(start + value.$bytes[0], start + value.$bytes[1]) : value));
}
