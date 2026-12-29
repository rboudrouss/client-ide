import { Buffer } from '@jspm/core/nodelibs/buffer';

const URL_SAFE = 'base64url';
const { toString, write } = Buffer.prototype;
const { byteLength, from, isEncoding } = Buffer;
const known = (encoding) => (encoding === URL_SAFE ? 'base64' : encoding);

Buffer.prototype.toString = function (encoding, ...range) {
  const text = toString.call(this, known(encoding), ...range);
  return encoding === URL_SAFE ? text.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') : text;
};
Buffer.prototype.write = function (text, ...rest) {
  return write.call(this, text, ...rest.map(known));
};
Buffer.from = (value, encoding, length) => from(value, known(encoding), length);
Buffer.byteLength = (text, encoding) => byteLength(text, known(encoding));
Buffer.isEncoding = (encoding) => isEncoding(known(encoding));

export { Buffer };
