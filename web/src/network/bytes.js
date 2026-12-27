export function concatenate(...parts) {
  const joined = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

export const uint16 = (value) => [value >> 8, value & 0xff];
export const uint24 = (value) => [value >> 16, (value >> 8) & 0xff, value & 0xff];
export const readUint16 = (bytes, offset = 0) => (bytes[offset] << 8) | bytes[offset + 1];

export class ByteReader {
  #bytes;
  #offset = 0;

  constructor(bytes) {
    this.#bytes = bytes;
  }

  get remaining() {
    return this.#bytes.length - this.#offset;
  }

  take(length) {
    if (length > this.remaining) throw new Error('truncated message');
    this.#offset += length;
    return this.#bytes.subarray(this.#offset - length, this.#offset);
  }

  number(size) {
    return this.take(size).reduce((value, byte) => value * 256 + byte, 0);
  }

  vector(size) {
    return this.take(this.number(size));
  }
}
