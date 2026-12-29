import { Buffer } from '@jspm/core/nodelibs/buffer';

const URL_SAFE = 'base64url';
const UTF8 = /^utf-?8$/i;
const LONG = 24;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
const { toString, write } = Buffer.prototype;
const { byteLength, from, isEncoding } = Buffer;
const { toBase64, toHex } = Uint8Array.prototype;
const DECODERS = { base64: Uint8Array.fromBase64, [URL_SAFE]: Uint8Array.fromBase64, hex: Uint8Array.fromHex };
const ENCODERS = {
  base64: toBase64 && ((bytes) => toBase64.call(bytes)),
  [URL_SAFE]: toBase64 && ((bytes) => toBase64.call(bytes, { alphabet: URL_SAFE, omitPadding: true })),
  hex: toHex && ((bytes) => toHex.call(bytes)),
};
const known = (encoding) => (encoding === URL_SAFE ? 'base64' : encoding);
const isUtf8 = (encoding) => encoding === undefined || encoding === null || UTF8.test(encoding);
const viewOf = (bytes) => from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

Buffer.prototype.toString = function (encoding, start = 0, end = this.length) {
  const isWhole = start <= 0 && end >= this.length;
  const asText = isUtf8(encoding) ? this.buffer instanceof ArrayBuffer && ((bytes) => decoder.decode(bytes)) : ENCODERS[encoding];
  if (asText && end - start > LONG) return asText(isWhole ? this : this.subarray(Math.max(0, start), Math.max(0, end)));
  const text = toString.call(this, known(encoding), start, end);
  return encoding === URL_SAFE ? text.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') : text;
};
Buffer.prototype.write = function (text, ...rest) {
  if (text.length > LONG && !rest.length && this.buffer instanceof ArrayBuffer) return encoder.encodeInto(text, this).written;
  return write.call(this, text, ...rest.map(known));
};
Buffer.from = (value, encoding, length) => {
  if (typeof value !== 'string' || value.length <= LONG) return from(value, known(encoding), length);
  if (isUtf8(encoding)) return viewOf(encoder.encode(value));
  try {
    return viewOf(DECODERS[encoding](value));
  } catch {
    return from(value, known(encoding));
  }
};
Buffer.byteLength = (text, encoding) => (typeof text === 'string' && text.length > LONG && isUtf8(encoding) ? encoder.encode(text).length : byteLength(text, known(encoding)));
Buffer.prototype.equals = function (other) {
  if (!(other instanceof Uint8Array)) throw Object.assign(new TypeError('The "otherBuffer" argument must be an instance of Buffer or Uint8Array.'), { code: 'ERR_INVALID_ARG_TYPE' });
  return this === other || Buffer.compare(this, other) === 0;
};
Buffer.isEncoding = (encoding) => isEncoding(known(encoding));

export { Buffer };
