import address from 'client-ide-node/sqlite.wasm?url';
import { Buffer } from '../buffer.js';
import { compiled } from '../compiled.js';
import { Storage } from './storage.js';

export const [OK, ERROR, BUSY, ROW, DONE] = [0, 1, 5, 100, 101];
export const [INTEGER, FLOAT, TEXT, BLOB] = [1, 2, 3, 4];
const COPIED = -1;
const SCRATCH = 1 << 16;
const SHORT = 24;
const MOST_BYTES_PER_UNIT = 3;
const UNSUPPORTED = -1;
const TOO_BIG = 18;
const FAILED = -1;
const PARTS = ['call', 'final', 'value', 'inverse'];

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

export class Library {
  #heap;
  #integers;
  #scratch;
  #isBusy = false;
  #registered = new Map();
  #next = 1;
  thrown;

  constructor(runtime) {
    const storage = new Storage(runtime);
    this.remove = (path) => storage.remove(path);
    const registered = (id) => this.#registered.get(id);
    const imports = {
      ...storage.imports({ view: this.view, text: this.text, setInteger: (at, value) => { this.integers[at >> 2] = value; }, writeText: this.writeText }),
      random: (to, size) => this.view(to, size).set(crypto.getRandomValues(new Uint8Array(size))),
      call: (id, part, context, count, values) => this.guarded(() => registered(id)[PARTS[part]](context, Array.from(this.integers.subarray(values >> 2, (values >> 2) + count))), () => this.fail(context, '')),
      forget: (id) => { this.#registered.delete(id); },
      connect: (id, database, count, names, parameters) => this.guarded(() => {
        const table = registered(id).connect(database, Array.from(this.integers.subarray(names >> 2, (names >> 2) + count), this.text));
        this.integers[parameters >> 2] = table.parameters.length;
        return this.register(table);
      }, () => 0),
      refusal: (id, parameter) => this.allocatedText(`virtual table parameter "${registered(id).parameters[parameter]}" can only be constrained by the '=' operator`),
      scan: (id, cursor, given, values) => this.guarded(() => this.#scan(registered(id), cursor, given, values), () => FAILED),
      advance: (cursor) => this.guarded(() => this.#advance(registered(cursor)), () => FAILED),
      column: (cursor, context, column) => this.guarded(() => {
        const { row, table } = registered(cursor);
        table.answer(context, row[column]);
        return OK;
      }, () => ERROR),
      authorize: (id, action, ...names) => this.guarded(() => registered(id).authorize(action, ...names.map(this.text)), () => ERROR),
      chooses: (id, table) => this.guarded(() => Number(registered(id).chooses(this.text(table))), () => 0),
      settles: (id, kind) => this.guarded(() => registered(id).settles(kind), () => 2),
      changed: (id, kind, database, table, row) => this.guarded(() => registered(id).changed(kind, this.text(database), this.text(table), row), () => {}),
    };
    this.api = new WebAssembly.Instance(compiled(new URL(address, import.meta.url)), { 'client-ide': imports, wasi_snapshot_preview1: { environ_get: () => OK, environ_sizes_get: this.#noEnvironment, proc_exit: () => { throw new Error('SQLite has stopped'); } } }).exports;
    this.api._initialize();
    this.#scratch = this.api.sqlite3_malloc64(BigInt(SCRATCH));
  }

  #noEnvironment = (count, size) => {
    this.integers[count >> 2] = this.integers[size >> 2] = 0;
    return OK;
  };

  #scan(table, cursor, given, values) {
    let next = values >> 2;
    const parameters = table.parameters.map((_, i) => (given & (1 << i) ? table.read(this.integers[next++]) : undefined));
    if (parameters.includes(null)) return 0;
    const scanned = { table, rows: table.generate(...parameters) };
    this.#registered.set(cursor, scanned);
    return this.#advance(scanned);
  }

  #advance(scanned) {
    const { value, done } = scanned.rows.next();
    scanned.row = value;
    return Number(!done);
  }

  get heap() {
    if (!this.#heap?.length) this.#heap = new Uint8Array(this.api.memory.buffer);
    return this.#heap;
  }

  get integers() {
    if (!this.#integers?.length) this.#integers = new Int32Array(this.api.memory.buffer);
    return this.#integers;
  }

  register(callbacks) {
    this.#registered.set(this.#next, callbacks);
    return this.#next++;
  }

  unregister(id) {
    this.#registered.delete(id);
  }

  guarded(run, otherwise) {
    try {
      return run();
    } catch (error) {
      this.thrown ??= { error };
      return otherwise();
    }
  }

  takeThrown() {
    const { thrown } = this;
    this.thrown = undefined;
    return thrown;
  }

  view = (start, size) => this.heap.subarray(start, start + size);

  bytes(start, size) {
    return this.heap.slice(start, start + size);
  }

  textOf(start, size) {
    const { heap } = this;
    if (size <= SHORT) {
      let text = '';
      let at = start;
      for (; at < start + size && heap[at] < 128; at++) text += String.fromCharCode(heap[at]);
      if (at === start + size) return text;
    }
    return decoder.decode(heap.subarray(start, start + size));
  }

  text = (start) => (start ? this.textOf(start, this.heap.indexOf(0, start) - start) : null);

  writeText = (text, to, size) => {
    const { read, written } = encoder.encodeInto(text, this.view(to, size - 1));
    this.heap[to + written] = 0;
    return read === text.length;
  };

  allocatedText(text) {
    const bytes = encoder.encode(`${text}\0`);
    const start = this.api.sqlite3_malloc64(BigInt(bytes.length));
    this.heap.set(bytes, start);
    return start;
  }

  #withScratch(size, run) {
    const isShared = size <= SCRATCH && !this.#isBusy;
    const start = isShared ? this.#scratch : this.api.sqlite3_malloc64(BigInt(size));
    if (!start) throw new RangeError('Out of memory');
    if (isShared) this.#isBusy = true;
    try {
      return run(start);
    } finally {
      if (isShared) this.#isBusy = false;
      else this.api.sqlite3_free(start);
    }
  }

  withBytes(bytes, run) {
    return this.#withScratch(bytes.length + 1, (start) => {
      this.heap.set(bytes, start);
      this.heap[start + bytes.length] = 0;
      return run(start, bytes.length);
    });
  }

  withText(text, run) {
    const size = text.length * MOST_BYTES_PER_UNIT + 1;
    if (size > SCRATCH) return this.withBytes(encoder.encode(text), run);
    return this.#withScratch(size, (start) => {
      const { written } = encoder.encodeInto(text, this.view(start, size));
      this.heap[start + written] = 0;
      return run(start, written);
    });
  }

  withPointers(count, run) {
    const start = this.api.sqlite3_malloc64(BigInt(count * 8));
    try {
      return run(start, (i) => this.integers[(start >> 2) + i * 2]);
    } finally {
      this.api.sqlite3_free(start);
    }
  }

  open(name, flags) {
    return this.withPointers(1, (to, at) => this.withText(name, (start) => {
      const status = this.api.sqlite3_open_v2(start, to, flags, 0);
      return { status, database: at(0) };
    }));
  }

  prepare(database, sql, flags = 0) {
    return this.withPointers(2, (to, at) => this.withText(sql, (start, size) => {
      const status = this.api.sqlite3_prepare_v3(database, start, size + 1, flags, to, to + 8);
      const used = at(1) - start;
      return { status, statement: at(0), rest: status || used >= size ? '' : this.textOf(at(1), size - used) };
    }));
  }

  column(statement, i, readInteger) {
    const { api } = this;
    switch (api.sqlite3_column_type(statement, i)) {
      case INTEGER: return readInteger ? readInteger(api.sqlite3_column_int64(statement, i)) : api.sqlite3_column_double(statement, i);
      case FLOAT: return api.sqlite3_column_double(statement, i);
      case TEXT: {
        const start = api.sqlite3_column_text(statement, i);
        return this.textOf(start, api.sqlite3_column_bytes(statement, i));
      }
      case BLOB: {
        const start = api.sqlite3_column_blob(statement, i);
        return this.bytes(start, api.sqlite3_column_bytes(statement, i));
      }
      default: return null;
    }
  }

  value(given, readInteger) {
    const { api } = this;
    switch (api.sqlite3_value_type(given)) {
      case INTEGER: return readInteger ? readInteger(api.sqlite3_value_int64(given)) : api.sqlite3_value_double(given);
      case FLOAT: return api.sqlite3_value_double(given);
      case TEXT: {
        const start = api.sqlite3_value_text(given);
        return this.textOf(start, api.sqlite3_value_bytes(given));
      }
      case BLOB: {
        const start = api.sqlite3_value_blob(given);
        return this.bytes(start, api.sqlite3_value_bytes(given));
      }
      default: return null;
    }
  }

  #give(kind, value, ...to) {
    const { api } = this;
    if (typeof value === 'number') return api[`sqlite3_${kind}_double`](...to, value);
    if (typeof value === 'string') return this.withText(value, (start, size) => api[`sqlite3_${kind}_text`](...to, start, size, COPIED));
    if (value === null) return api[`sqlite3_${kind}_null`](...to);
    if (typeof value === 'bigint') return BigInt.asIntN(64, value) === value ? api[`sqlite3_${kind}_int64`](...to, value) : TOO_BIG;
    if (ArrayBuffer.isView(value)) return this.withBytes(new Uint8Array(value.buffer, value.byteOffset, value.byteLength), (start, size) => api[`sqlite3_${kind}_blob`](...to, start, size, COPIED));
    return UNSUPPORTED;
  }

  bind(statement, i, value) {
    if (typeof value === 'number') return this.api.sqlite3_bind_double(statement, i, value);
    return this.#give('bind', value, statement, i);
  }

  answer(context, value) {
    return this.#give('result', value, context) ?? OK;
  }

  fail(context, message) {
    this.withText(message, (start, size) => this.api.sqlite3_result_error(context, start, size));
  }

  names(statement, kind = 'name') {
    return Array.from({ length: this.api.sqlite3_column_count(statement) }, (_, i) => this.text(this.api[`sqlite3_column_${kind}`](statement, i)));
  }

  parameters(statement) {
    return Array.from({ length: this.api.sqlite3_bind_parameter_count(statement) }, (_, i) => this.text(this.api.sqlite3_bind_parameter_name(statement, i + 1)));
  }

  expanded(statement) {
    const start = this.api.sqlite3_expanded_sql(statement);
    const text = this.text(start);
    this.api.sqlite3_free(start);
    return text;
  }

  message(database) {
    return this.text(this.api.sqlite3_errmsg(database));
  }

  meaning(status) {
    return this.text(this.api.sqlite3_errstr(status));
  }

  serialized(database, name) {
    return this.withPointers(1, (to) => {
      const start = this.withText(name, (text) => this.api.sqlite3_serialize(database, text, to, 0));
      const size = Number(new BigInt64Array(this.api.memory.buffer, to, 1)[0]);
      if (!start) return size > 0 ? undefined : new Uint8Array();
      const bytes = Buffer.from(this.bytes(start, size));
      this.api.sqlite3_free(start);
      return bytes;
    });
  }

  deserialize(database, name, bytes, flags) {
    const size = BigInt(bytes.length);
    const start = bytes.length ? this.api.sqlite3_malloc64(size) : 0;
    this.heap.set(bytes, start);
    return this.withText(name, (text) => this.api.sqlite3_deserialize(database, text, start, size, size, flags));
  }
}
