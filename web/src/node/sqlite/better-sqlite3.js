import { Buffer } from '../buffer.js';
import codes from './codes.json';
import { DONE, OK, ROW } from './library.js';
import { rowReader } from './rows.js';
import { OPEN } from './storage.js';

const [FOREIGN_KEYS, DEFENSIVE, DOUBLE_QUOTES_IN_QUERIES, DOUBLE_QUOTES_IN_SCHEMAS] = [1002, 1010, 1013, 1014];
const [DETERMINISTIC, DIRECT_ONLY] = [0x800, 0x80000];
const [PERSISTENT, REPREPARE] = [1, 5];
const [DESERIALIZED, READ_ONLY] = [3, 4];
const [TOO_BIG, OUT_OF_RANGE] = [18, 25];
const [LENGTH, SQL_LENGTH] = [0, 1];
const LONGEST_TEXT = 2 ** 29 - 24;
const INHERITED = 2;
const [FLAT, PLUCK, EXPAND, RAW] = ['flat', 'pluck', 'expand', 'raw'];
const NAMES = new Map(Object.entries(codes).map(([name, code]) => [code, name]));
const REST = /^(?:[\s;]|\/\*[\s\S]*?(?:\*\/|$)|--[^\n]*(?:\n|$))*/;
const ORDINALS = ['first', 'second', 'third'];

const asBigInt = (integer) => integer;
const isPlain = (value) => {
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
};
function expect(value, kind, position = 0) {
  if (typeof value !== kind) throw new TypeError(`Expected ${ORDINALS[position]} argument to be a ${kind}`);
  return value;
}
const constantly = (target, values) => Object.defineProperties(target, Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value, enumerable: true }])));

export function createBetterSqlite3(library) {
  const { api } = library;
  let SqliteError = Error;

  const errorWith = (message, status) => new SqliteError(message, NAMES.get(status) ?? NAMES.get(status & 0xff) ?? `UNKNOWN_SQLITE_ERROR_${status}`);
  const errorOf = (database) => {
    const thrown = library.takeThrown();
    return thrown ? thrown.error : errorWith(library.message(database), api.sqlite3_extended_errcode(database));
  };
  const buffered = (value) => (value instanceof Uint8Array ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : value);
  const finalizing = new FinalizationRegistry((statement) => api.sqlite3_finalize(statement));

  function bindValue(statement, i, value) {
    const isBindable = !ArrayBuffer.isView(value) || value instanceof Uint8Array;
    const status = isBindable ? library.bind(statement, i, value === undefined ? null : value) : -1;
    if (status === OK) return;
    if (status === TOO_BIG) throw new RangeError('The bound string, buffer, or bigint is too big');
    if (status === OUT_OF_RANGE) throw new RangeError('Too many parameter values were provided');
    throw status < 0 ? new TypeError('SQLite3 can only bind numbers, strings, bigints, buffers, and null') : new Error('An unexpected error occured while trying to bind parameters');
  }

  class Statement {
    #state;
    #statement;
    #names;
    #count;
    #mode = FLAT;
    #isLocked = false;
    #isBound;
    #readsBigInts;
    #returnsData;
    #reprepared = -1;
    #read;

    constructor(state, statement, { source, database, isPragma, isExplained }) {
      this.#state = state;
      this.#statement = statement;
      this.#isBound = isExplained;
      this.#readsBigInts = state.readsBigInts;
      this.#returnsData = isPragma || api.sqlite3_column_count(statement) > 0;
      const parameters = library.parameters(statement);
      this.#count = parameters.length;
      this.#names = parameters.flatMap((name, i) => (name === null ? [] : [[name.slice(1), i + 1]]));
      state.statements.add(new WeakRef(this));
      finalizing.register(this, statement, this);
      constantly(this, { reader: this.#returnsData, readonly: api.sqlite3_stmt_readonly(statement) !== 0, source, database });
      Object.defineProperty(this, 'busy', { enumerable: true, get: () => Boolean(this.#statement) && this.#isLocked });
    }

    static finalize(statement) {
      if (!statement?.#statement) return;
      finalizing.unregister(statement);
      api.sqlite3_finalize(statement.#statement);
      statement.#statement = undefined;
    }

    #free() {
      this.#state.free();
      if (this.#isLocked) throw new TypeError('This statement is busy executing a query');
    }

    #bindAll(given) {
      const statement = this.#statement;
      let [anonymous, count, isNamed] = [0, 0, false];
      const bindNext = (value) => {
        do anonymous++; while (api.sqlite3_bind_parameter_name(statement, anonymous));
        bindValue(statement, anonymous, value);
        count++;
      };
      for (const value of given) {
        if (Array.isArray(value)) {
          for (const each of value) bindNext(each);
          continue;
        }
        if (typeof value === 'object' && value !== null && !(value instanceof Uint8Array)) {
          if (isPlain(value)) {
            if (isNamed) throw new TypeError('You cannot specify named parameters in two different objects');
            isNamed = true;
            for (const [name, i] of this.#names) {
              if (!Object.hasOwn(value, name)) throw new RangeError(`Missing named parameter "${name}"`);
              bindValue(statement, i, value[name]);
              count++;
            }
            continue;
          }
          if (this.#names.length) throw new TypeError('Named parameters can only be passed within plain objects');
        }
        bindNext(value);
      }
      if (count === this.#count) return;
      if (count > this.#count) throw new RangeError('Too many parameter values were provided');
      throw !isNamed && this.#names.length ? new TypeError('Missing named parameters') : new RangeError('Too few parameter values were provided');
    }

    #bindOnce(given) {
      try {
        this.#bindAll(given);
      } catch (error) {
        api.sqlite3_clear_bindings(this.#statement);
        throw error;
      }
    }

    #start(given, { changes = false } = {}) {
      if (!changes && !this.#returnsData) throw new TypeError('This statement does not return data. Use run() instead');
      this.#state.usable();
      this.#free();
      if (changes) this.#state.unread();
      if (!this.#isBound) this.#bindOnce(given);
      else if (given.length) throw new TypeError('This statement already has bound parameters');
    }

    #running(run) {
      const state = this.#state;
      state.isBusy = true;
      try {
        state.log(this.#statement);
        return run();
      } finally {
        state.isBusy = false;
        this.#end();
      }
    }

    #end() {
      if (!this.#statement) return;
      api.sqlite3_reset(this.#statement);
      if (!this.#isBound) api.sqlite3_clear_bindings(this.#statement);
    }

    #step() {
      const status = api.sqlite3_step(this.#statement);
      if (status !== ROW && status !== DONE) throw errorOf(this.#state.database);
      return status === ROW;
    }

    #row(mode, readsBigInts) {
      const statement = this.#statement;
      const readInteger = readsBigInts ? asBigInt : undefined;
      const read = (i) => buffered(library.column(statement, i, readInteger));
      if (mode === PLUCK) return read(0);
      if (mode === RAW) return Array.from({ length: api.sqlite3_column_count(statement) }, (_, i) => read(i));
      if (mode === EXPAND) {
        const tables = library.names(statement, 'table_name');
        const row = {};
        library.names(statement).forEach((name, i) => { (row[tables[i] ?? '$'] ??= {})[name] = read(i); });
        return row;
      }
      const count = api.sqlite3_stmt_status(statement, REPREPARE, 0);
      if (count !== this.#reprepared) {
        this.#reprepared = count;
        this.#read = rowReader(library.names(statement));
      }
      return this.#read(read);
    }

    run(...given) {
      this.#start(given, { changes: true });
      const { database } = this.#state;
      const before = api.sqlite3_total_changes64(database);
      return this.#running(() => {
        this.#step();
        const status = api.sqlite3_reset(this.#statement);
        if (status !== OK) throw errorOf(database);
        const id = api.sqlite3_last_insert_rowid(database);
        return { changes: api.sqlite3_total_changes64(database) === before ? 0 : Number(api.sqlite3_changes64(database)), lastInsertRowid: this.#readsBigInts ? id : Number(id) };
      });
    }

    get(...given) {
      this.#start(given);
      return this.#running(() => (this.#step() ? this.#row(this.#mode, this.#readsBigInts) : undefined));
    }

    all(...given) {
      this.#start(given);
      return this.#running(() => {
        const rows = [];
        while (this.#step()) rows.push(this.#row(this.#mode, this.#readsBigInts));
        return rows;
      });
    }

    iterate(...given) {
      this.#start(given);
      const state = this.#state;
      const [mode, readsBigInts] = [this.#mode, this.#readsBigInts];
      let [isAlive, isLogged] = [true, false];
      this.#isLocked = true;
      state.iterators++;
      const finish = () => {
        if (isAlive) {
          isAlive = false;
          this.#isLocked = false;
          state.iterators--;
          this.#end();
        }
        return { value: undefined, done: true };
      };
      const next = () => {
        state.free();
        if (!isAlive) return finish();
        state.isBusy = true;
        try {
          if (!isLogged) {
            isLogged = true;
            state.log(this.#statement);
          }
          const hasRow = this.#step();
          state.isBusy = false;
          return hasRow ? { value: this.#row(mode, readsBigInts), done: false } : finish();
        } catch (error) {
          finish();
          throw error;
        } finally {
          state.isBusy = false;
        }
      };
      const leave = () => {
        state.free();
        return finish();
      };
      return constantly(Object.assign(Object.create(StatementIterator.prototype), { next, return: leave }), { statement: this });
    }

    bind(...given) {
      if (this.#isBound) throw new TypeError('The bind() method can only be invoked once per statement object');
      this.#state.usable();
      this.#free();
      this.#bindOnce(given);
      this.#isBound = true;
      return this;
    }

    #choose(mode, given) {
      if (!this.#returnsData) throw new TypeError(`The ${mode}() method is only for statements that return data`);
      this.#free();
      const isWanted = given.length ? expect(given[0], 'boolean') : true;
      this.#mode = isWanted ? mode : this.#mode === mode ? FLAT : this.#mode;
      return this;
    }

    pluck(...given) {
      return this.#choose(PLUCK, given);
    }

    expand(...given) {
      return this.#choose(EXPAND, given);
    }

    raw(...given) {
      return this.#choose(RAW, given);
    }

    safeIntegers(...given) {
      this.#free();
      this.#readsBigInts = given.length ? expect(given[0], 'boolean') : true;
      return this;
    }

    columns() {
      if (!this.#returnsData) throw new TypeError('The columns() method is only for statements that return data');
      this.#state.usable();
      const kinds = { name: 'name', column: 'origin_name', table: 'table_name', database: 'database_name', type: 'decltype' };
      const known = Object.entries(kinds).map(([property, kind]) => [property, library.names(this.#statement, kind)]);
      return Array.from({ length: api.sqlite3_column_count(this.#statement) }, (_, i) => Object.fromEntries(known.map(([property, values]) => [property, values[i]])));
    }

    toString() {
      return (this.#statement && this.#isBound && library.expanded(this.#statement)) || this.source;
    }
  }

  class StatementIterator {
    [Symbol.iterator]() {
      return this;
    }
  }

  class State {
    isBusy = false;
    iterators = 0;
    readsBigInts = false;
    isUnsafe = false;
    statements = new Set();
    backups = new Set();

    constructor(database, logger) {
      this.database = database;
      this.logger = logger;
    }

    free() {
      if (this.isBusy) throw new TypeError('This database connection is busy executing a query');
    }

    usable() {
      if (!this.database) throw new TypeError('The database connection is not open');
      this.free();
    }

    unread(isStrict = false) {
      if (this.iterators && (isStrict || !this.isUnsafe)) throw new TypeError('This database connection is busy executing a query');
    }

    idle() {
      this.usable();
      this.unread(true);
      return this.database;
    }

    log(statement) {
      const { logger } = this;
      logger?.(library.expanded(statement) ?? library.text(api.sqlite3_sql(statement)));
    }
  }

  class Backup {
    #state;
    #copy;
    #running;
    #path;
    #removes;

    constructor(state, owner, from, path, isNew) {
      this.#state = state;
      const { status, database } = library.open(path, OPEN.READWRITE | OPEN.CREATE);
      this.#copy = database;
      if (status === OK) this.#running = library.withText(`main\0${from}`, (start) => api.sqlite3_backup_init(database, start, state.database, start + 5));
      if (!this.#running) {
        const error = errorOf(database);
        api.sqlite3_close_v2(database);
        throw error;
      }
      this.#path = path;
      this.#removes = isNew;
      state.backups.add(this);
      constantly(this, { database: owner });
    }

    transfer(pages) {
      if (!this.#state.database) throw new TypeError('The database connection is not open');
      const status = api.sqlite3_backup_step(this.#running, pages) & 0xff;
      if (status !== OK && status !== DONE && status !== codes.SQLITE_BUSY) throw errorWith(library.meaning(status), status);
      if (status === DONE) this.#removes = false;
      return { totalPages: api.sqlite3_backup_pagecount(this.#running), remainingPages: api.sqlite3_backup_remaining(this.#running) };
    }

    close() {
      if (!this.#running) return this;
      this.#state.backups.delete(this);
      api.sqlite3_backup_finish(this.#running);
      api.sqlite3_close_v2(this.#copy);
      this.#running = undefined;
      if (this.#removes) library.remove(this.#path);
      return this;
    }
  }

  class Database {
    #state;

    constructor(path, name, isInMemory, isReadOnly, mustExist, timeout, logger, content, descriptor) {
      if (typeof descriptor === 'number') throw new TypeError('Databases cannot be opened from file descriptors in a browser');
      const { status, database } = library.open(path, isReadOnly ? OPEN.READONLY : OPEN.READWRITE | (mustExist ? 0 : OPEN.CREATE));
      try {
        if (status !== OK) throw errorOf(database);
        api.sqlite3_extended_result_codes(database, 1);
        api.sqlite3_busy_timeout(database, timeout);
        api.sqlite3_limit(database, LENGTH, LONGEST_TEXT);
        api.sqlite3_limit(database, SQL_LENGTH, LONGEST_TEXT);
        for (const [option, value] of [[FOREIGN_KEYS, 1], [DEFENSIVE, 1], [DOUBLE_QUOTES_IN_QUERIES, 0], [DOUBLE_QUOTES_IN_SCHEMAS, 0]]) api.configure(database, option, value);
        if (content) {
          const loaded = library.deserialize(database, 'main', content, DESERIALIZED | (isReadOnly ? READ_ONLY : 0));
          if (loaded !== OK) throw errorWith(loaded === codes.SQLITE_ERROR ? 'unable to deserialize database' : library.meaning(loaded), loaded);
        }
      } catch (error) {
        api.sqlite3_close_v2(database);
        throw error;
      }
      this.#state = new State(database, typeof logger === 'function' ? logger : undefined);
      constantly(this, { memory: isInMemory, readonly: isReadOnly, name });
      Object.defineProperties(this, {
        open: { enumerable: true, get: () => Boolean(this.#state.database) },
        inTransaction: { enumerable: true, get: () => Boolean(this.#state.database) && !api.sqlite3_get_autocommit(this.#state.database) },
      });
    }

    prepare(source, database, isPragma = false, isExplained = false) {
      expect(source, 'string');
      const state = this.#state;
      state.usable();
      if (isPragma) state.unread();
      const { status, statement, rest } = library.prepare(state.database, source, isPragma || isExplained ? 0 : PERSISTENT);
      if (status !== OK) throw errorOf(state.database);
      if (!statement) throw new RangeError('The supplied SQL string contains no statements');
      if (rest.replace(REST, '')) {
        api.sqlite3_finalize(statement);
        throw new RangeError('The supplied SQL string contains more than one statement');
      }
      return new Statement(state, statement, { source, database, isPragma, isExplained });
    }

    exec(source) {
      const state = this.#state;
      expect(source, 'string');
      state.usable();
      state.unread();
      state.isBusy = true;
      try {
        if (!state.logger) {
          if (library.withText(source, (start) => api.sqlite3_exec(state.database, start, 0, 0, 0)) !== OK) throw errorOf(state.database);
          return;
        }
        for (let left = source.replace(REST, ''); left;) {
          const { status, statement, rest } = library.prepare(state.database, left);
          if (status !== OK) throw errorOf(state.database);
          try {
            state.log(statement);
            while (api.sqlite3_step(statement) === ROW);
          } finally {
            if (api.sqlite3_finalize(statement) !== OK && !library.thrown) library.thrown = { error: errorOf(state.database) };
          }
          const thrown = library.takeThrown();
          if (thrown) throw thrown.error;
          left = rest.replace(REST, '');
        }
      } finally {
        state.isBusy = false;
      }
    }

    backup(owner, from, path, isNew) {
      this.#state.idle();
      return new Backup(this.#state, owner, from, path, isNew);
    }

    serialize(name) {
      return library.serialized(this.#state.idle(), name) ?? Buffer.alloc(0);
    }

    #answering(subject) {
      return (context, value) => {
        const isAnswerable = !ArrayBuffer.isView(value) || value instanceof Uint8Array;
        const status = isAnswerable ? library.answer(context, value ?? null) : -1;
        if (status === TOO_BIG) throw new RangeError(`${subject} a bigint that was too big`);
        if (status < 0) throw new TypeError(`${subject} an invalid value`);
      };
    }

    #arguments(readsBigInts) {
      const readInteger = (readsBigInts === INHERITED ? this.#state.readsBigInts : readsBigInts) ? asBigInt : undefined;
      return (values) => values.map((value) => buffered(library.value(value, readInteger)));
    }

    #define(create) {
      if (create(this.#state.database) !== OK) throw errorOf(this.#state.database);
    }

    function(run, name, count, readsBigInts, isDeterministic, isDirectOnly) {
      this.#state.idle();
      const [answer, read] = [this.#answering(`User-defined function ${name}() returned`), this.#arguments(readsBigInts)];
      const id = library.register({ call: (context, values) => answer(context, run(...read(values))) });
      const flags = (isDeterministic ? DETERMINISTIC : 0) | (isDirectOnly ? DIRECT_ONLY : 0);
      this.#define((database) => library.withText(name, (start) => api.create_function(database, start, count, flags, id)));
    }

    aggregate(start, step, inverse, result, name, count, readsBigInts, isDeterministic, isDirectOnly) {
      this.#state.idle();
      const [answer, read] = [this.#answering(`User-defined function ${name}() returned`), this.#arguments(readsBigInts)];
      const running = new Map();
      const using = (context, run) => {
        const key = api.sqlite3_aggregate_context(context, 8);
        try {
          if (!running.has(key)) running.set(key, { value: typeof start === 'function' ? start() : start });
          return run(running.get(key));
        } catch (error) {
          running.set(key, { hasFailed: true });
          throw error;
        }
      };
      const advance = (run) => (context, values) => using(context, (state) => {
        if (state.hasFailed) return;
        const value = run(state.value, ...read(values));
        if (value !== undefined) state.value = value;
      });
      const conclude = (context, state) => answer(context, result ? result(state.value) : state.value);
      const id = library.register({
        call: advance(step),
        inverse: inverse && advance(inverse),
        value: (context) => using(context, (state) => {
          state.isWindow = true;
          if (!state.hasFailed) conclude(context, state);
        }),
        final: (context) => {
          try {
            using(context, (state) => { if (!state.hasFailed && !state.isWindow) conclude(context, state); });
          } finally {
            running.delete(api.sqlite3_aggregate_context(context, 8));
          }
        },
      });
      const flags = (isDeterministic ? DETERMINISTIC : 0) | (isDirectOnly ? DIRECT_ONLY : 0);
      this.#define((database) => library.withText(name, (text) => api.create_aggregate(database, text, count, flags, id, inverse ? 1 : 0)));
    }

    table(create, module, isReadyMade) {
      this.#state.idle();
      const answer = this.#answering(`Virtual table module "${module}" yielded`);
      const connect = (database, names) => {
        const [sql, generate, parameters, readsBigInts, isDirectOnly] = create(...names);
        if (library.withText(sql, (start) => api.declare_table(database, start, Number(isDirectOnly))) !== OK) throw errorWith(`failed to declare virtual table "${names[2]}"`, codes.SQLITE_ERROR);
        const read = this.#arguments(readsBigInts);
        return { parameters, generate, answer, read: (value) => read([value])[0] };
      };
      const id = library.register({ connect });
      this.#define((database) => library.withText(module, (start) => api.create_module(database, start, id, Number(isReadyMade))));
    }

    loadExtension(path) {
      expect(path, 'string');
      this.#state.idle();
      throw new SqliteError('Extensions cannot be loaded in a browser', 'SQLITE_ERROR');
    }

    close() {
      const state = this.#state;
      if (!state.database) return;
      state.idle();
      for (const statement of state.statements) Statement.finalize(statement.deref());
      for (const backup of state.backups) backup.close();
      api.sqlite3_close_v2(state.database);
      state.database = undefined;
    }

    defaultSafeIntegers(...given) {
      this.#state.readsBigInts = given.length ? expect(given[0], 'boolean') : true;
    }

    unsafeMode(...given) {
      this.#state.usable();
      this.#state.isUnsafe = given.length ? expect(given[0], 'boolean') : true;
      api.configure(this.#state.database, DEFENSIVE, Number(!this.#state.isUnsafe));
    }
  }

  return {
    Database,
    Statement,
    StatementIterator,
    Backup,
    initialize: (ErrorType) => { SqliteError = ErrorType; },
    setErrorConstructor: (ErrorType) => { SqliteError = ErrorType; },
  };
}
