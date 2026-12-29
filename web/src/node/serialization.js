const VERSION = 15;
const VIEWS = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'DataView', 'Buffer', 'BigInt64Array', 'BigUint64Array', 'Float16Array'];
const BUFFER = VIEWS.indexOf('Buffer');
const FLAGS = { g: 1, i: 2, m: 4, y: 8, u: 16, s: 32, d: 128, v: 256 };
const ERRORS = { E: 'EvalError', R: 'RangeError', F: 'ReferenceError', S: 'SyntaxError', T: 'TypeError', U: 'URIError' };
const code = (character) => character.charCodeAt(0);
const typeOf = (value) => Object.prototype.toString.call(value).slice('[object '.length, -1);
const isIndex = (key) => String(key >>> 0) === key;

class Writer {
  #bytes = new Uint8Array(1024);
  #size = 0;
  #ids = new Map();
  #isBuffer;

  constructor(isBuffer) {
    this.#isBuffer = isBuffer;
    this.#raw([0xff, VERSION]);
  }

  get written() {
    return this.#bytes.slice(0, this.#size);
  }

  #raw(bytes) {
    if (this.#size + bytes.length > this.#bytes.length) {
      const larger = new Uint8Array(Math.max(this.#bytes.length * 2, this.#size + bytes.length));
      larger.set(this.#bytes.subarray(0, this.#size));
      this.#bytes = larger;
    }
    this.#bytes.set(bytes, this.#size);
    this.#size += bytes.length;
  }

  #tag(character) {
    this.#raw([code(character)]);
  }

  #uint(value) {
    const bytes = [];
    let rest = value;
    for (; rest >= 0x80; rest = Math.floor(rest / 0x80)) bytes.push((rest % 0x80) | 0x80);
    this.#raw([...bytes, rest]);
  }

  #double(value) {
    this.#raw(new Uint8Array(new Float64Array([value]).buffer));
  }

  #bigint(value) {
    const digits = [];
    for (let rest = value < 0n ? -value : value; rest; rest >>= 64n) digits.push(BigInt.asUintN(64, rest));
    this.#uint(digits.length * 16 + (value < 0n ? 1 : 0));
    this.#raw(new Uint8Array(new BigUint64Array(digits).buffer));
  }

  #string(text) {
    if (/^[\0-\xff]*$/.test(text)) {
      this.#tag('"');
      this.#uint(text.length);
      this.#raw(Uint8Array.from(text, code));
      return;
    }
    const size = text.length * 2;
    const headerSize = 1 + Math.max(1, Math.ceil(Math.log2(size + 1) / 7));
    if ((this.#size + headerSize) % 2) this.#raw([0]);
    this.#tag('c');
    this.#uint(size);
    this.#raw(new Uint8Array(Uint16Array.from({ length: text.length }, (_, i) => text.charCodeAt(i)).buffer));
  }

  write(value) {
    if (value === undefined) this.#tag('_');
    else if (value === null) this.#tag('0');
    else if (typeof value === 'boolean') this.#tag(value ? 'T' : 'F');
    else if (typeof value === 'number') this.#number(value);
    else if (typeof value === 'string') this.#string(value);
    else if (typeof value === 'bigint') {
      this.#tag('Z');
      this.#bigint(value);
    } else if (typeof value === 'object') this.#object(value);
    else throw new DOMException(`${String(value)} could not be cloned.`, 'DataCloneError');
    return this;
  }

  #number(value) {
    if (Number.isInteger(value) && !Object.is(value, -0) && value === (value | 0)) {
      this.#tag('I');
      this.#uint(((value << 1) ^ (value >> 31)) >>> 0);
      return;
    }
    this.#tag('N');
    this.#double(value);
  }

  #properties(value, keys) {
    for (const key of keys) {
      if (isIndex(key)) this.#number(Number(key));
      else this.#string(key);
      this.write(value[key]);
    }
    return keys.length;
  }

  #object(value) {
    if (this.#ids.has(value)) {
      this.#tag('^');
      this.#uint(this.#ids.get(value));
      return;
    }
    this.#ids.set(value, this.#ids.size);
    const type = typeOf(value);
    if (ArrayBuffer.isView(value)) this.#view(value, type);
    else if (Array.isArray(value)) this.#array(value);
    else if (value instanceof Error) this.#error(value);
    else if (type in this.#others) this.#others[type](value);
    else {
      this.#tag('o');
      const count = this.#properties(value, Object.keys(value));
      this.#tag('{');
      this.#uint(count);
    }
  }

  #view(view, type) {
    this.#tag('\\');
    this.#uint(this.#isBuffer(view) ? BUFFER : VIEWS.indexOf(type));
    this.#uint(view.byteLength);
    this.#raw(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  }

  #array(array) {
    this.#tag('A');
    this.#uint(array.length);
    for (let i = 0; i < array.length; i++) {
      if (i in array) this.write(array[i]);
      else this.#tag('-');
    }
    const count = this.#properties(array, Object.keys(array).filter((key) => !isIndex(key)));
    this.#tag('$');
    this.#uint(count);
    this.#uint(array.length);
  }

  #error(error) {
    this.#tag('r');
    const kind = Object.keys(ERRORS).find((tag) => ERRORS[tag] === error.name);
    if (kind) this.#tag(kind);
    if (error.message !== undefined) {
      this.#tag('m');
      this.#string(String(error.message));
    }
    if (typeof error.stack === 'string') {
      this.#tag('s');
      this.#string(error.stack);
    }
    if (Object.hasOwn(error, 'cause')) {
      this.#tag('c');
      this.write(error.cause);
    }
    this.#tag('.');
  }

  #others = {
    Date: (date) => { this.#tag('D'); this.#double(date.getTime()); },
    Boolean: (boxed) => this.#tag(boxed.valueOf() ? 'y' : 'x'),
    Number: (boxed) => { this.#tag('n'); this.#double(boxed.valueOf()); },
    BigInt: (boxed) => { this.#tag('z'); this.#bigint(boxed.valueOf()); },
    String: (boxed) => { this.#tag('s'); this.#string(boxed.valueOf()); },
    RegExp: ({ source, flags }) => {
      this.#tag('R');
      this.#string(source);
      this.#uint([...flags].reduce((sum, flag) => sum + FLAGS[flag], 0));
    },
    Map: (map) => {
      this.#tag(';');
      const entries = [...map].flat();
      entries.forEach((item) => this.write(item));
      this.#tag(':');
      this.#uint(entries.length);
    },
    Set: (set) => {
      this.#tag("'");
      const items = [...set];
      items.forEach((item) => this.write(item));
      this.#tag(',');
      this.#uint(items.length);
    },
    ArrayBuffer: (buffer) => {
      this.#tag('B');
      this.#uint(buffer.byteLength);
      this.#raw(new Uint8Array(buffer));
    },
  };
}

class Reader {
  #bytes;
  #at = 0;
  #objects = [];
  #asBuffer;

  constructor(bytes, asBuffer) {
    this.#bytes = bytes;
    this.#asBuffer = asBuffer;
    if (bytes[0] === 0xff) {
      this.#at = 1;
      this.#uint();
    }
  }

  #peek() {
    while (this.#bytes[this.#at] === 0) this.#at++;
    if (this.#at >= this.#bytes.length) throw new Error('Unable to deserialize cloned data.');
    return String.fromCharCode(this.#bytes[this.#at]);
  }

  #tag() {
    const tag = this.#peek();
    this.#at++;
    return tag;
  }

  #uint() {
    let value = 0;
    for (let factor = 1; ; factor *= 0x80) {
      const byte = this.#bytes[this.#at++];
      value += (byte & 0x7f) * factor;
      if (byte < 0x80) return value;
    }
  }

  #raw(size) {
    this.#at += size;
    return this.#bytes.slice(this.#at - size, this.#at);
  }

  #double() {
    return new Float64Array(new Uint8Array(this.#raw(8)).buffer)[0];
  }

  #bigint() {
    const field = this.#uint();
    const digits = new BigUint64Array(new Uint8Array(this.#raw(field >> 1)).buffer);
    const value = digits.reduceRight((sum, digit) => (sum << 64n) | digit, 0n);
    return field & 1 ? -value : value;
  }

  #keep(object) {
    this.#objects.push(object);
    return object;
  }

  #fill(object, end) {
    while (this.#peek() !== end) {
      const key = this.read();
      object[key] = this.read();
    }
    this.#at++;
    this.#uint();
    return object;
  }

  #until(end, add) {
    while (this.#peek() !== end) add();
    this.#at++;
    this.#uint();
  }

  #readers = {
    _: () => undefined,
    '-': () => undefined,
    0: () => null,
    T: () => true,
    F: () => false,
    I: () => {
      const value = this.#uint();
      return (value >>> 1) ^ -(value & 1);
    },
    U: () => this.#uint(),
    N: () => this.#double(),
    Z: () => this.#bigint(),
    '"': () => this.#raw(this.#uint()).reduce((text, byte) => text + String.fromCharCode(byte), ''),
    c: () => new TextDecoder('utf-16le', { ignoreBOM: true }).decode(this.#raw(this.#uint())),
    S: () => new TextDecoder().decode(this.#raw(this.#uint())),
    '^': () => this.#objects[this.#uint()],
    o: () => this.#fill(this.#keep({}), '{'),
    A: () => {
      const array = this.#keep(new Array(this.#uint()));
      for (let i = 0; i < array.length; i++) {
        if (this.#peek() === '-') this.#at++;
        else array[i] = this.read();
      }
      this.#fill(array, '$');
      this.#uint();
      return array;
    },
    a: () => {
      const array = this.#fill(this.#keep(new Array(this.#uint())), '@');
      this.#uint();
      return array;
    },
    D: () => this.#keep(new Date(this.#double())),
    y: () => this.#keep(Object(true)),
    x: () => this.#keep(Object(false)),
    n: () => this.#keep(Object(this.#double())),
    z: () => this.#keep(Object(this.#bigint())),
    s: () => this.#keep(Object(this.read())),
    R: () => {
      const source = this.read();
      const bits = this.#uint();
      return this.#keep(new RegExp(source, Object.keys(FLAGS).filter((flag) => bits & FLAGS[flag]).join('')));
    },
    ';': () => {
      const map = this.#keep(new Map());
      this.#until(':', () => {
        const key = this.read();
        map.set(key, this.read());
      });
      return map;
    },
    "'": () => {
      const set = this.#keep(new Set());
      this.#until(',', () => set.add(this.read()));
      return set;
    },
    B: () => this.#keep(this.#raw(this.#uint()).buffer),
    '\\': () => {
      const type = VIEWS[this.#uint()];
      const bytes = this.#raw(this.#uint());
      return this.#keep(type === 'Buffer' ? this.#asBuffer(bytes) : new globalThis[type](new Uint8Array(bytes).buffer));
    },
    r: () => {
      const error = this.#keep(new Error());
      for (let tag = this.#tag(); tag !== '.'; tag = this.#tag()) {
        if (tag in ERRORS) Object.setPrototypeOf(error, globalThis[ERRORS[tag]].prototype);
        else Object.defineProperty(error, { m: 'message', c: 'cause', s: 'stack' }[tag], { value: this.read(), configurable: true, writable: true });
      }
      return error;
    },
  };

  read() {
    const tag = this.#tag();
    if (!Object.hasOwn(this.#readers, tag)) throw new Error('Unable to deserialize cloned data.');
    return this.#readers[tag]();
  }
}

export const createSerialization = (Buffer) => ({
  serialize: (value) => Buffer.from(new Writer(Buffer.isBuffer).write(value).written),
  deserialize: (bytes) => new Reader(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), (copied) => Buffer.from(copied)).read(),
});
