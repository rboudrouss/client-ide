import { Buffer } from '../buffer.js';
import codes from './codes.json';
import { DONE, OK, ROW } from './library.js';
import { rowReader } from './rows.js';
import { OPEN } from './storage.js';

const FULL_MUTEX = 0x10000;
const DEFAULT_TIMEOUT = 1000;
const REPREPARE = 5;
const TURN = 8;
const MISUSE = 21;
const NAMES = new Map(Object.entries(codes).filter(([, code]) => code < 256).map(([name, code]) => [code, name]));
const CHANGES = { 9: 'delete', 18: 'insert', 23: 'update' };
const OPENING = { OPEN_READONLY: 1, OPEN_READWRITE: 2, OPEN_CREATE: 4, OPEN_FULLMUTEX: FULL_MUTEX, OPEN_URI: 64, OPEN_SHAREDCACHE: 0x20000, OPEN_PRIVATECACHE: 0x40000 };
const LIMITS = ['LENGTH', 'SQL_LENGTH', 'COLUMN', 'EXPR_DEPTH', 'COMPOUND_SELECT', 'VDBE_OP', 'FUNCTION_ARG', 'ATTACHED', 'LIKE_PATTERN_LENGTH', 'VARIABLE_NUMBER', 'TRIGGER_DEPTH', 'WORKER_THREADS'];

const errorWith = (message, errno) => Object.assign(new Error(`${NAMES.get(errno & 0xff)}: ${message}`), { errno, code: NAMES.get(errno & 0xff) });
const isDirect = (value) => typeof value !== 'object' || value === null || value instanceof RegExp || value instanceof Date || value instanceof Uint8Array;
function optionalFunction(value, position) {
  if (value !== undefined && typeof value !== 'function') throw new TypeError(`Argument ${position} must be a function`);
  return value;
}

function bindable(value) {
  if (typeof value === 'boolean' || value instanceof Date) return Number(value);
  if (value instanceof RegExp) return String(value);
  return typeof value === 'object' && value !== null && !(value instanceof Uint8Array) ? '[object Object]' : value;
}

function parametersOf(given) {
  const [first] = given;
  if (!given.length) return [];
  if (Array.isArray(first)) return first.map((value, i) => [i + 1, value]);
  if (isDirect(first)) return given.map((value, i) => [i + 1, value]);
  return Object.entries(first).map(([name, value]) => [Number.isInteger(Number(name)) ? Number(name) : name, value]);
}

export function createSqlite3(library, { setImmediate }) {
  const { api } = library;

  class Database {
    #database;
    #isClosed = false;
    #isClosing = false;
    #tasks = [];
    #isScheduled = false;
    #watching = 0;
    #events = new Set();
    open = false;

    constructor(filename, ...given) {
      if (typeof filename !== 'string') throw new TypeError('String expected');
      const mode = Number.isInteger(given[0]) ? given.shift() : OPEN.READWRITE | OPEN.CREATE | FULL_MUTEX;
      const callback = typeof given[0] === 'function' ? given[0] : undefined;
      Object.defineProperties(this, { filename: { value: filename }, mode: { value: mode }, open: { enumerable: false } });
      this.schedule(() => {
        const { status, database } = library.open(filename, mode);
        if (status !== OK) {
          const error = errorWith(library.message(database), status);
          api.sqlite3_close_v2(database);
          this.#tasks = undefined;
          return this.answer(this, callback, error);
        }
        api.sqlite3_busy_timeout(database, DEFAULT_TIMEOUT);
        this.#database = database;
        this.open = true;
        callback?.call(this, null);
        return this.emit('open');
      });
    }

    get handle() {
      return this.#database;
    }

    answer(target, callback, error, ...values) {
      if (callback) callback.call(target, error, ...values);
      else if (error) target.emit('error', error);
    }

    schedule(run, target = this, callback = undefined) {
      if (!this.#tasks) return;
      this.#tasks.push({ run, target, callback, isLate: this.#isClosed });
      this.#continue();
    }

    resume(run) {
      this.#tasks.unshift({ run });
      this.#continue();
    }

    #continue() {
      if (this.#isScheduled) return;
      this.#isScheduled = true;
      setImmediate(() => {
        this.#isScheduled = false;
        const end = performance.now() + TURN;
        try {
          while (this.#tasks?.length && performance.now() < end) this.#next();
        } finally {
          if (this.#tasks?.length) this.#continue();
        }
      });
    }

    #next() {
      const { run, target, callback, isLate } = this.#tasks.shift();
      if (!this.#isClosed) run();
      else if (target !== this) return;
      else if (isLate) this.answer(this, callback, errorWith('Database is closed', MISUSE));
      else this.#abandon([callback, ...this.#tasks.splice(0).flatMap((task) => (task.target === this ? task.callback : []))].filter(Boolean));
    }

    #abandon(callbacks) {
      const error = errorWith('Database handle is closed', MISUSE);
      if (!callbacks.length) this.emit('error', error);
      for (const callback of callbacks) callback.call(this, error);
    }

    #then(callback, work) {
      optionalFunction(callback, 1);
      this.schedule(() => {
        const status = work() ?? OK;
        this.answer(this, callback, status === OK ? null : errorWith(library.message(this.#database), status));
      }, this, callback);
      return this;
    }

    exec(sql, callback) {
      if (typeof sql !== 'string') throw new TypeError('Argument 0 must be a string');
      return this.#then(callback, () => {
        this.trace(sql);
        return library.withText(sql, (start) => api.sqlite3_exec(this.#database, start, 0, 0, 0));
      });
    }

    wait(callback) {
      return this.#then(callback, () => OK);
    }

    loadExtension(filename, callback) {
      this.schedule(() => this.answer(this, callback, errorWith('Extensions cannot be loaded in a browser', codes.SQLITE_ERROR)), this, callback);
      return this;
    }

    close(callback) {
      optionalFunction(callback, 0);
      this.#isClosing = this.open && !this.#tasks.length;
      this.schedule(() => {
        this.#isClosing = false;
        const status = api.sqlite3_close(this.#database);
        if (status !== OK) return this.answer(this, callback, errorWith(library.message(this.#database), status));
        this.#database = undefined;
        this.#isClosed = true;
        this.open = false;
        callback?.call(this, null);
        return this.emit('close');
      }, this, callback);
      return this;
    }

    serialize(run) {
      optionalFunction(run, 0)?.call(this);
      return this;
    }

    parallelize(run) {
      return this.serialize(run);
    }

    configure(option, value, limit) {
      if (arguments.length < 2) throw new TypeError('Expected 2 arguments');
      const settings = {
        trace: () => this.#toggle('trace', value),
        profile: () => this.#toggle('profile', value),
        change: () => this.#watch(value),
        busyTimeout: () => api.sqlite3_busy_timeout(this.#database, value),
        limit: () => api.sqlite3_limit(this.#database, value, limit),
      };
      if (!Object.hasOwn(settings, option)) throw new TypeError(`${option} is not a valid configuration option`);
      if (option === 'busyTimeout' && !Number.isInteger(value)) throw new TypeError('Value must be an integer');
      this.schedule(settings[option]);
      return this;
    }

    #toggle(event, isWanted) {
      if (isWanted) this.#events.add(event);
      else this.#events.delete(event);
    }

    #watch(isWanted) {
      if (Boolean(this.#watching) === Boolean(isWanted)) return;
      if (this.#watching) library.unregister(this.#watching);
      this.#watching = isWanted ? library.register({ changed: (kind, database, table, row) => setImmediate(() => this.emit('change', CHANGES[kind], database, table, row)) }) : 0;
      api.watch_changes(this.#database, this.#watching);
    }

    trace(sql) {
      if (this.#events.has('trace')) this.emit('trace', sql);
    }

    profile(sql, milliseconds) {
      if (this.#events.has('profile')) this.emit('profile', sql, milliseconds);
    }

    interrupt() {
      if (!this.open) throw new Error('Database is not open');
      if (this.#isClosing) throw new Error('Database is closing');
      api.sqlite3_interrupt(this.#database);
      return this;
    }
  }

  class Statement {
    #owner;
    #statement;
    #status = OK;
    #isFinalized = false;
    #hasFailed = false;
    #reprepared = -1;
    #read;

    constructor(owner, sql, callback) {
      if (!(owner instanceof Database)) throw new TypeError('Database object expected');
      if (typeof sql !== 'string') throw new TypeError('SQL query expected');
      if (callback !== undefined && typeof callback !== 'function') throw new TypeError('Callback expected');
      Object.defineProperty(this, 'sql', { value: sql });
      this.#owner = owner;
      owner.schedule(() => {
        const { status, statement } = library.prepare(owner.handle, sql);
        if (status !== OK) {
          this.#hasFailed = this.#isFinalized = true;
          return owner.answer(this, callback, errorWith(library.message(owner.handle), status));
        }
        this.#statement = statement;
        return callback?.call(this, null);
      }, owner, callback);
    }

    #schedule(given, work) {
      const values = [...given];
      const callback = typeof values.at(-1) === 'function' ? values.pop() : undefined;
      const parameters = parametersOf(values);
      this.#owner.schedule(() => {
        if (this.#hasFailed) return;
        if (this.#isFinalized) {
          this.#owner.answer(this, callback, errorWith('Statement is already finalized', MISUSE));
          return;
        }
        work({ parameters, callback });
      }, this, callback);
      return this;
    }

    #error() {
      return errorWith(library.message(this.#owner.handle), this.#status);
    }

    #bind(parameters) {
      if (!parameters.length) return true;
      api.sqlite3_reset(this.#statement);
      api.sqlite3_clear_bindings(this.#statement);
      for (const [place, value] of parameters) {
        if (value === undefined) continue;
        const i = typeof place === 'number' ? place : library.withText(place, (start) => api.sqlite3_bind_parameter_index(this.#statement, start));
        this.#status = library.bind(this.#statement, i, bindable(value));
        if (this.#status !== OK) return false;
      }
      return true;
    }

    #restart(parameters) {
      if (!parameters.length) api.sqlite3_reset(this.#statement);
      return this.#bind(parameters);
    }

    #step() {
      this.#status = api.sqlite3_step(this.#statement);
      return this.#status === ROW;
    }

    #timed(run) {
      const start = performance.now();
      const sql = library.expanded(this.#statement) ?? this.sql;
      this.#owner.trace(sql);
      const result = run();
      this.#owner.profile(sql, performance.now() - start);
      return result;
    }

    #row() {
      const statement = this.#statement;
      const count = api.sqlite3_stmt_status(statement, REPREPARE, 0);
      if (count !== this.#reprepared) {
        this.#reprepared = count;
        this.#read = rowReader(library.names(statement));
      }
      return this.#read((i) => {
        const value = library.column(statement, i);
        return value instanceof Uint8Array ? Buffer.from(value.buffer) : value;
      });
    }

    bind(...given) {
      return this.#schedule(given, ({ parameters, callback }) => {
        const isBound = this.#bind(parameters);
        this.#owner.answer(this, callback, isBound ? null : this.#error());
      });
    }

    get(...given) {
      return this.#schedule(given, ({ parameters, callback }) => {
        const isStarting = this.#status !== DONE || parameters.length;
        const row = isStarting && this.#bind(parameters) && this.#timed(() => this.#step()) ? this.#row() : undefined;
        if (this.#status !== ROW && this.#status !== DONE) return this.#owner.answer(this, callback, this.#error());
        return row ? callback?.call(this, null, row) : callback?.call(this, null);
      });
    }

    run(...given) {
      return this.#schedule(given, ({ parameters, callback }) => {
        if (this.#restart(parameters)) this.#timed(() => this.#step());
        if (this.#status !== ROW && this.#status !== DONE) return this.#owner.answer(this, callback, this.#error());
        this.lastID = Number(api.sqlite3_last_insert_rowid(this.#owner.handle));
        this.changes = Number(api.sqlite3_changes64(this.#owner.handle));
        return callback?.call(this, null);
      });
    }

    all(...given) {
      return this.#schedule(given, ({ parameters, callback }) => {
        const rows = [];
        if (this.#restart(parameters)) this.#timed(() => { while (this.#step()) rows.push(this.#row()); });
        return this.#status === DONE ? callback?.call(this, null, rows) : this.#owner.answer(this, callback, this.#error());
      });
    }

    each(...given) {
      const isCompleted = typeof given.at(-1) === 'function' && typeof given.at(-2) === 'function';
      const completed = isCompleted ? given.pop() : undefined;
      return this.#schedule(given, ({ parameters, callback }) => {
        const [owner, start, sql] = [this.#owner, performance.now(), library.expanded(this.#statement) ?? this.sql];
        owner.trace(sql);
        let [hasMore, count] = [this.#restart(parameters), 0];
        const advance = () => {
          const end = performance.now() + TURN;
          try {
            while (hasMore && performance.now() < end) {
              hasMore = this.#step();
              if (!hasMore) break;
              count++;
              callback?.call(this, null, this.#row());
            }
          } finally {
            if (hasMore) owner.resume(advance);
          }
          if (hasMore) return;
          owner.profile(sql, performance.now() - start);
          if (this.#status !== DONE) owner.answer(this, callback, this.#error());
          completed?.call(this, null, count);
        };
        advance();
      });
    }

    reset(callback) {
      return this.#schedule(callback ? [callback] : [], () => {
        api.sqlite3_reset(this.#statement);
        this.#status = OK;
        callback?.call(this, null);
      });
    }

    finalize(callback) {
      this.#schedule(callback ? [callback] : [], () => {
        this.#isFinalized = true;
        api.sqlite3_finalize(this.#statement);
        callback?.call(this);
      });
      return this.#owner;
    }
  }

  class Backup {
    #owner;
    #other;
    #running;
    #status = OK;
    #waiting = 0;
    #isFinished = false;
    idle = true;
    completed = false;
    failed = false;
    remaining = -1;
    pageCount = -1;
    retryErrors = [];

    constructor(owner, filename, source, destination, isFileDestination, callback) {
      Object.defineProperties(this, { filename: { value: filename }, sourceName: { value: source }, destName: { value: destination }, filenameIsDest: { value: isFileDestination } });
      this.#owner = owner;
      owner.schedule(() => {
        const { status, database } = library.open(filename, OPEN.READWRITE | OPEN.CREATE);
        this.#other = database;
        const [to, from] = isFileDestination ? [database, owner.handle] : [owner.handle, database];
        if (status === OK) this.#running = library.withText(`${destination}\0${source}`, (start) => api.sqlite3_backup_init(to, start, from, start + new TextEncoder().encode(destination).length + 1));
        if (this.#running) return callback?.call(this, null);
        const error = errorWith(library.message(status === OK ? to : database), status || api.sqlite3_errcode(to));
        this.failed = this.#isFinished = true;
        this.#end();
        return owner.answer(this, callback, error);
      }, owner, callback);
    }

    #end() {
      if (this.#running) api.sqlite3_backup_finish(this.#running);
      if (this.#other) api.sqlite3_close_v2(this.#other);
      this.#running = this.#other = undefined;
    }

    #schedule(callback, work) {
      this.idle = false;
      this.#waiting++;
      this.#owner.schedule(() => {
        this.idle = !--this.#waiting;
        if (this.#isFinished) this.#owner.answer(this, callback, errorWith('Backup is already finished', MISUSE));
        else work();
      }, this, callback);
      return this;
    }

    step(pages, callback) {
      return this.#schedule(callback, () => {
        if (this.#running) {
          this.#status = api.sqlite3_backup_step(this.#running, pages);
          this.remaining = api.sqlite3_backup_remaining(this.#running);
          this.pageCount = api.sqlite3_backup_pagecount(this.#running);
        }
        const isRunning = this.#status === OK || this.#status === DONE;
        if (this.#status !== OK && this.retryErrors.length && !this.retryErrors.includes(this.#status)) this.#end();
        if (this.#status === DONE) this.completed = true;
        else if (!this.#running) this.failed = true;
        if (isRunning) callback?.call(this, null, this.completed);
        else this.#owner.answer(this, callback, errorWith(library.meaning(this.#status), this.#status));
      });
    }

    finish(callback) {
      return this.#schedule(callback, () => {
        this.#isFinished = true;
        this.failed = !this.completed;
        this.#end();
        callback?.call(this);
      });
    }
  }

  return {
    Database, Statement, Backup,
    ...OPENING,
    VERSION: library.text(api.sqlite3_libversion()),
    SOURCE_ID: library.text(api.sqlite3_sourceid()),
    VERSION_NUMBER: api.sqlite3_libversion_number(),
    ...Object.fromEntries([...NAMES].filter(([code]) => code <= 26).map(([code, name]) => [name.slice('SQLITE_'.length), code])),
    ...Object.fromEntries(LIMITS.map((name, i) => [`LIMIT_${name}`, i])),
  };
}
