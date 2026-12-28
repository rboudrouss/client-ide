import { concatenate } from './network/bytes.js';

const BLOCK = 512;
const CHUNK = 2 ** 18;
const LONGEST_NAME = 100;
const LONG_NAME = 'L';
const REGULAR_FILE = '0';
const CHECKSUM_START = 148;
const CHECKSUM_SIZE = 8;

const octal = (value, size) => `${value.toString(8).padStart(size - 1, '0')}\0`;
const padding = (size) => new Uint8Array(-size & (BLOCK - 1));

function header(name, size, mode, type) {
  const block = new Uint8Array(BLOCK);
  const encoder = new TextEncoder();
  const place = (offset, value) => block.set(typeof value === 'string' ? encoder.encode(value) : value, offset);
  place(0, name.subarray(0, LONGEST_NAME));
  place(100, octal(mode, 8) + octal(0, 8) + octal(0, 8) + octal(size, 12) + octal(0, 12) + ' '.repeat(CHECKSUM_SIZE) + type);
  place(257, 'ustar  \0');
  place(CHECKSUM_START, octal(block.reduce((sum, byte) => sum + byte, 0), CHECKSUM_SIZE - 1));
  return block;
}

function* parts(path, mode, content) {
  const name = new TextEncoder().encode(`${path}\0`);
  if (name.length > LONGEST_NAME) yield* [header(new TextEncoder().encode('././@LongLink'), name.length, 0, LONG_NAME), name, padding(name.length)];
  yield* [header(name, content.length, mode, REGULAR_FILE), content, padding(content.length)];
}

async function* chunks(files) {
  let waiting = [];
  let size = 0;
  for await (const { path, mode, content } of files) {
    for (const part of parts(path, mode, content)) {
      waiting.push(part);
      size += part.length;
    }
    if (size < CHUNK) continue;
    yield concatenate(...waiting);
    waiting = [];
    size = 0;
  }
  yield concatenate(...waiting, new Uint8Array(2 * BLOCK));
}

export function tarStream(files) {
  const content = chunks(files);
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await content.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
  });
}
