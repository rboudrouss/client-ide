import { Buffer } from '../buffer.js';

export const [BOOLEAN, INTEGER, BIT_STRING, OCTET_STRING, NULL, OBJECT, SEQUENCE] = [0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x30];
export const explicit = (number) => 0xa0 + number;

class Value {
  constructor(tag, content, whole) {
    Object.assign(this, { tag, content, whole });
  }

  get children() {
    const children = [];
    for (let at = 0; at < this.content.length;) {
      const child = read(this.content.subarray(at));
      children.push(child);
      at += child.whole.length;
    }
    return children;
  }

  get number() {
    return withoutZeros(this.content);
  }

  get oid() {
    const [first, ...others] = this.#arcs();
    const root = Math.min(Math.trunc(first / 40), 2);
    return [root, first - root * 40, ...others].join('.');
  }

  get bits() {
    return this.content.subarray(1);
  }

  * #arcs() {
    let arc = 0;
    for (const byte of this.content) {
      arc = arc * 128 + (byte & 127);
      if (byte < 128) {
        yield arc;
        arc = 0;
      }
    }
  }
}

export function read(bytes) {
  let size = bytes[1];
  let start = 2;
  if (size > 128) {
    const length = size - 128;
    size = bytes.subarray(2, 2 + length).reduce((total, byte) => total * 256 + byte, 0);
    start += length;
  }
  if (!(start + size <= bytes.length) || bytes[1] === 128) throw new RangeError('not DER');
  return new Value(bytes[0], bytes.subarray(start, start + size), bytes.subarray(0, start + size));
}

export function withoutZeros(bytes) {
  const start = bytes.findIndex((byte) => byte !== 0);
  return Buffer.from(start < 0 ? [0] : bytes.subarray(start));
}

export function padded(bytes, size) {
  const short = withoutZeros(bytes);
  if (short.length > size) throw new RangeError('the number is too long');
  return Buffer.concat([Buffer.alloc(size - short.length), short]);
}

export function write(tag, ...parts) {
  const content = Buffer.concat(parts);
  if (content.length < 128) return Buffer.concat([Buffer.from([tag, content.length]), content]);
  const length = withoutZeros(Buffer.from(content.length.toString(16).padStart(8, '0'), 'hex'));
  return Buffer.concat([Buffer.from([tag, 128 + length.length]), length, content]);
}

export const sequence = (...parts) => write(SEQUENCE, ...parts);
export const octets = (bytes) => write(OCTET_STRING, bytes);
export const bitString = (bytes) => write(BIT_STRING, Buffer.from([0]), bytes);
export const nothing = write(NULL);

export function integer(value) {
  const bytes = typeof value === 'number' ? withoutZeros(Buffer.from(value.toString(16).padStart(8, '0'), 'hex')) : withoutZeros(value);
  return write(INTEGER, ...(bytes[0] > 127 ? [Buffer.from([0])] : []), bytes);
}

export function object(oid) {
  const [first, second, ...others] = oid.split('.').map(Number);
  const bytes = [first * 40 + second, ...others].flatMap((arc) => {
    const digits = [arc % 128];
    for (let rest = Math.trunc(arc / 128); rest; rest = Math.trunc(rest / 128)) digits.unshift(128 + (rest % 128));
    return digits;
  });
  return write(OBJECT, Buffer.from(bytes));
}
