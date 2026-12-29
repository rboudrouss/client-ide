import { fileURLToPath } from '@jspm/core/nodelibs/url';
import constants from '../constants.json';
import { DONE, OK, ROW } from './library.js';
import { rowReader } from './rows.js';
import { OPEN } from './storage.js';

const [FOREIGN_KEYS, DEFENSIVE, DOUBLE_QUOTES_IN_QUERIES, DOUBLE_QUOTES_IN_SCHEMAS] = [1002, 1010, 1013, 1014];
const [DETERMINISTIC, DIRECT_ONLY] = [0x800, 0x80000];
const DESERIALIZED = 3;
const LIMITS = ['length', 'sqlLength', 'column', 'exprDepth', 'compoundSelect', 'vdbeOp', 'functionArg', 'attach', 'likePatternLength', 'variableNumber', 'triggerDepth'];
const COUNTERS = { fullscanStep: 1, sort: 2, autoindex: 3, vmStep: 4, reprepare: 5, run: 6, filterMiss: 7, filterHit: 8, memused: 99 };
const DEFAULT_CAPACITY = 1000;
const OWN = Symbol('own');

const failure = (Type, code, message) => Object.assign(new Type(message), { code });
const wrongState = (message) => failure(Error, 'ERR_INVALID_STATE', message);
const wrongType = (name, expected) => failure(TypeError, 'ERR_INVALID_ARG_TYPE', `The "${name}" argument must be ${expected}.`);
const exactly = (integer) => {
  const number = Number(integer);
  if (!Number.isSafeInteger(number)) throw failure(RangeError, 'ERR_OUT_OF_RANGE', `Value is too large to be represented as a JavaScript number: ${integer}`);
  return number;
};
const asBigInt = (integer) => integer;

function checked(given, kinds, { prefix = 'options', name = prefix } = {}) {
  if (given === undefined) return {};
  if (typeof given !== 'object' || given === null) throw wrongType(name, 'an object');
  for (const [property, kind] of Object.entries(kinds)) {
    if (given[property] !== undefined && typeof given[property] !== kind) throw wrongType(`${prefix}.${property}`, `a${kind === 'object' ? 'n' : ''} ${kind}`);
  }
  return given;
}

function pathOf(given) {
  const path = given instanceof Uint8Array ? new TextDecoder().decode(given) : given instanceof URL ? fileURLToPath(given) : given;
  if (typeof path !== 'string' || path.includes('\0')) throw wrongType('path', 'a string, Uint8Array, or URL without null bytes');
  return path;
}

export function createNodeSqlite(library) {
  const { api } = library;
  const errorWith = (message, errcode) => Object.assign(failure(Error, 'ERR_SQLITE_ERROR', message), { errcode, errstr: library.meaning(errcode) });
  const handles = new WeakMap();
  const finalizing = new FinalizationRegistry((statement) => api.sqlite3_finalize(statement));

  const errorOf = (database) => library.takeThrown()?.error ?? errorWith(library.message(database), api.sqlite3_extended_errcode(database));
  function check(database, status) {
    const thrown = library.takeThrown();
    if (thrown) throw thrown.error;
    if (status !== OK && status !== ROW && status !== DONE) throw errorOf(database);
    return status;
  }

  class StatementSync {
    #owner;
    #statement;
    #names;
    #reprepared = -1;
    #read;
    #readsBigInts;
    #returnsArrays;
    #allowsBareNames;
    #allowsUnknownNames;
    #run = 0;

    constructor(token, owner, statement, { readBigInts = false, returnArrays = false, allowBareNamedParameters = true, allowUnknownNamedParameters = false } = {}) {
      if (token !== OWN) throw failure(Error, 'ERR_ILLEGAL_CONSTRUCTOR', 'Illegal constructor');
      this.#owner = owner;
      this.#statement = statement;
      this.#readsBigInts = readBigInts;
      this.#returnsArrays = returnArrays;
      this.#allowsBareNames = allowBareNamedParameters;
      this.#allowsUnknownNames = allowUnknownNamedParameters;
      finalizing.register(this, statement, this);
    }

    #opened() {
      if (!this.#statement || !handles.get(this.#owner)?.database) throw wrongState('statement has been finalized');
      return this.#statement;
    }

    #parameters() {
      if (this.#names) return this.#names;
      const names = new Map();
      library.parameters(this.#statement).forEach((name, i) => {
        if (name === null) return;
        names.set(name, i + 1);
        const bare = name.slice(1);
        if (!this.#allowsBareNames) return;
        const known = names.get(bare);
        if (known !== undefined && known !== i + 1) {
          const other = [...names.keys()].find((each) => each !== bare && names.get(each) === known);
          throw wrongState(`Cannot create bare named parameter '${bare}' because of conflicting names '${other}' and '${name}'.`);
        }
        names.set(bare, i + 1);
      });
      this.#names = names;
      return names;
    }

    #bindValue(i, value) {
      const status = library.bind(this.#statement, i, value === undefined ? null : typeof value === 'boolean' ? Number(value) : value);
      if (status === OK) return;
      if (typeof value === 'bigint') throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', 'BigInt value is too large to bind.');
      if (status < 0) throw failure(TypeError, 'ERR_INVALID_ARG_TYPE', `Provided value cannot be bound to SQLite parameter ${i}.`);
      throw errorOf(handles.get(this.#owner).database);
    }

    #start(given) {
      const statement = this.#opened();
      api.sqlite3_reset(statement);
      this.#run++;
      const [first] = given;
      const isNamed = typeof first === 'object' && first !== null && !ArrayBuffer.isView(first);
      api.sqlite3_clear_bindings(statement);
      if (isNamed) {
        const names = this.#parameters();
        for (const name of Object.keys(first)) {
          const i = names.get(name);
          if (i !== undefined) this.#bindValue(i, first[name]);
          else if (!this.#allowsUnknownNames) throw wrongState(`Unknown named parameter '${name}'`);
        }
      }
      let i = 1;
      for (const value of isNamed ? given.slice(1) : given) {
        while (isNamed && this.#isNamed(i)) i++;
        this.#bindValue(i++, value);
      }
      return statement;
    }

    #isNamed(i) {
      return !(library.text(api.sqlite3_bind_parameter_name(this.#statement, i)) ?? '?').startsWith('?');
    }

    #step() {
      return check(handles.get(this.#owner).database, api.sqlite3_step(this.#statement));
    }

    #row() {
      const statement = this.#statement;
      const count = api.sqlite3_stmt_status(statement, COUNTERS.reprepare, 0);
      if (count !== this.#reprepared) {
        this.#reprepared = count;
        this.#read = rowReader(library.names(statement), { hasPrototype: false });
      }
      const readInteger = this.#readsBigInts ? asBigInt : undefined;
      const column = readInteger ? (i) => library.column(statement, i, readInteger) : (i) => {
        const value = library.column(statement, i);
        return Number.isInteger(value) && !Number.isSafeInteger(value) && api.sqlite3_column_type(statement, i) === 1 ? exactly(api.sqlite3_column_int64(statement, i)) : value;
      };
      return this.#returnsArrays ? Array.from({ length: api.sqlite3_column_count(statement) }, (_, i) => column(i)) : this.#read(column);
    }

    all(...given) {
      this.#start(given);
      const rows = [];
      try {
        while (this.#step() === ROW) rows.push(this.#row());
      } finally {
        api.sqlite3_reset(this.#statement);
      }
      return rows;
    }

    get(...given) {
      this.#start(given);
      try {
        return this.#step() === ROW ? this.#row() : undefined;
      } finally {
        api.sqlite3_reset(this.#statement);
      }
    }

    run(...given) {
      this.#start(given);
      const { database } = handles.get(this.#owner);
      try {
        while (this.#step() === ROW);
      } finally {
        api.sqlite3_reset(this.#statement);
      }
      const convert = this.#readsBigInts ? asBigInt : exactly;
      return { changes: convert(api.sqlite3_changes64(database)), lastInsertRowid: convert(api.sqlite3_last_insert_rowid(database)) };
    }

    iterate(...given) {
      this.#start(given);
      const run = this.#run;
      let isDone = false;
      const finish = (value) => {
        if (!isDone && run === this.#run && this.#statement) api.sqlite3_reset(this.#statement);
        isDone = true;
        return { __proto__: null, done: true, value };
      };
      const next = () => {
        if (isDone) return { __proto__: null, done: true, value: null };
        this.#opened();
        if (run !== this.#run) throw wrongState('iterator was invalidated');
        try {
          return this.#step() === ROW ? { __proto__: null, done: false, value: this.#row() } : finish(null);
        } catch (error) {
          finish();
          throw error;
        }
      };
      return Object.assign(Object.create(Iterator.prototype), { next, return: () => finish(null) });
    }

    columns() {
      const statement = this.#opened();
      const [name, column, table, database, type] = ['name', 'origin_name', 'table_name', 'database_name', 'decltype'].map((kind) => library.names(statement, kind));
      return name.map((_, i) => ({ __proto__: null, column: column[i], database: database[i], name: name[i], table: table[i], type: type[i] }));
    }

    get expandedSQL() {
      return library.expanded(this.#opened());
    }

    get sourceSQL() {
      return library.text(api.sqlite3_sql(this.#opened()));
    }

    #flag(value, name) {
      this.#opened();
      if (typeof value !== 'boolean') throw wrongType(name, 'a boolean');
      return value;
    }

    setAllowBareNamedParameters(value) {
      this.#allowsBareNames = this.#flag(value, 'allowBareNamedParameters');
      this.#names = undefined;
    }

    setAllowUnknownNamedParameters(value) {
      this.#allowsUnknownNames = this.#flag(value, 'enabled');
    }

    setReadBigInts(value) {
      this.#readsBigInts = this.#flag(value, 'readBigInts');
    }

    setReturnArrays(value) {
      this.#returnsArrays = this.#flag(value, 'returnArrays');
    }

    stat(counter) {
      const statement = this.#opened();
      if (typeof counter !== 'string') throw wrongType('counter', 'a string');
      if (!Object.hasOwn(COUNTERS, counter)) throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', `Unknown statement counter '${counter}'`);
      return api.sqlite3_stmt_status(statement, COUNTERS[counter], 0);
    }

    resetStats() {
      const statement = this.#opened();
      for (const counter of Object.values(COUNTERS)) api.sqlite3_stmt_status(statement, counter, 1);
    }

    close() {
      const statement = this.#opened();
      this.#statement = undefined;
      finalizing.unregister(this);
      api.sqlite3_finalize(statement);
    }

    [Symbol.dispose]() {
      if (this.#statement) this.close();
    }
  }

  class Session {
    #owner;
    #session;

    constructor(token, owner, session) {
      if (token !== OWN) throw failure(Error, 'ERR_ILLEGAL_CONSTRUCTOR', 'Illegal constructor');
      this.#owner = owner;
      this.#session = session;
    }

    #changes(read) {
      const { database } = databaseOf(this.#owner);
      if (!this.#session) throw wrongState('session is not open');
      return library.withPointers(2, (to, at) => {
        check(database, read(this.#session, to, to + 8));
        const bytes = library.bytes(at(1), at(0));
        api.sqlite3_free(at(1));
        return bytes;
      });
    }

    changeset() {
      return this.#changes(api.sqlite3session_changeset);
    }

    patchset() {
      return this.#changes(api.sqlite3session_patchset);
    }

    close() {
      databaseOf(this.#owner);
      if (!this.#session) throw wrongState('session is not open');
      this.#delete();
    }

    #delete() {
      api.sqlite3session_delete(this.#session);
      handles.get(this.#owner).sessions.delete(this);
      this.#session = undefined;
    }

    [Symbol.dispose]() {
      if (this.#session) this.#delete();
    }
  }

  class SQLTagStore {
    #owner;
    #known = new Map();
    capacity;

    constructor(token, owner, capacity) {
      if (token !== OWN) throw failure(Error, 'ERR_ILLEGAL_CONSTRUCTOR', 'Illegal constructor');
      this.#owner = owner;
      this.capacity = capacity;
    }

    get db() {
      return this.#owner;
    }

    get size() {
      return this.#known.size;
    }

    #statement(strings) {
      const sql = strings.join('?');
      const statement = this.#known.get(sql) ?? this.#owner.prepare(sql);
      this.#known.delete(sql);
      this.#known.set(sql, statement);
      if (this.#known.size > this.capacity) this.#known.delete(this.#known.keys().next().value);
      return statement;
    }

    get(strings, ...values) {
      return this.#statement(strings).get(...values);
    }

    all(strings, ...values) {
      return this.#statement(strings).all(...values);
    }

    iterate(strings, ...values) {
      return this.#statement(strings).iterate(...values);
    }

    run(strings, ...values) {
      return this.#statement(strings).run(...values);
    }

    clear() {
      this.#known.clear();
    }
  }

  function databaseOf(owner) {
    const state = handles.get(owner);
    if (!state?.database) throw wrongState('database is not open');
    return state;
  }

  const limitsOf = (owner) => Object.defineProperties({}, Object.fromEntries(LIMITS.map((name, i) => [name, {
    enumerable: true,
    get: () => api.sqlite3_limit(databaseOf(owner).database, i, -1),
    set: (value) => {
      if (value !== Infinity && !(Number.isInteger(value) && value >= 0)) throw failure(typeof value === 'number' ? RangeError : TypeError, typeof value === 'number' ? 'ERR_OUT_OF_RANGE' : 'ERR_INVALID_ARG_TYPE', 'Limit value must be a non-negative integer or Infinity.');
      api.sqlite3_limit(databaseOf(owner).database, i, Math.min(value, 2 ** 31 - 1));
    },
  }])));

  function answer(context, value) {
    if (value instanceof Promise) return library.fail(context, 'Asynchronous user-defined functions are not supported');
    if (typeof value === 'bigint' && BigInt.asIntN(64, value) !== value) return library.fail(context, 'BigInt value is too large for SQLite');
    const status = library.answer(context, value ?? null);
    return status < 0 ? library.fail(context, 'Returned JavaScript value cannot be converted to a SQLite value') : undefined;
  }
  const argumentsOf = (values, useBigInts) => values.map((value) => library.value(value, useBigInts ? asBigInt : exactly));

  class DatabaseSync {
    limits = limitsOf(this);

    constructor(path, options) {
      const location = pathOf(path);
      const settings = checked(options, {
        open: 'boolean', readOnly: 'boolean', enableForeignKeyConstraints: 'boolean', enableDoubleQuotedStringLiterals: 'boolean', allowExtension: 'boolean', timeout: 'number',
        readBigInts: 'boolean', returnArrays: 'boolean', allowBareNamedParameters: 'boolean', allowUnknownNamedParameters: 'boolean', defensive: 'boolean', limits: 'object',
      });
      Object.defineProperty(this, 'limits', { enumerable: false });
      handles.set(this, { location, settings, sessions: new Set() });
      if (settings.open ?? true) this.open();
    }

    get isOpen() {
      return Boolean(handles.get(this).database);
    }

    get isTransaction() {
      return !api.sqlite3_get_autocommit(databaseOf(this).database);
    }

    open() {
      const state = handles.get(this);
      if (state.database) throw wrongState('database is already open');
      const { settings, location } = state;
      const { status, database } = library.open(location, OPEN.URI | (settings.readOnly ? OPEN.READONLY : OPEN.READWRITE | OPEN.CREATE));
      if (status !== OK) {
        const error = errorOf(database);
        api.sqlite3_close_v2(database);
        throw error;
      }
      api.sqlite3_extended_result_codes(database, 1);
      const flags = { [FOREIGN_KEYS]: settings.enableForeignKeyConstraints ?? true, [DOUBLE_QUOTES_IN_QUERIES]: settings.enableDoubleQuotedStringLiterals ?? false, [DOUBLE_QUOTES_IN_SCHEMAS]: settings.enableDoubleQuotedStringLiterals ?? false, [DEFENSIVE]: settings.defensive ?? true };
      for (const [flag, isOn] of Object.entries(flags)) api.configure(database, Number(flag), Number(isOn));
      api.sqlite3_busy_timeout(database, settings.timeout ?? 0);
      state.database = database;
      for (const [name, value] of Object.entries(settings.limits ?? {})) if (LIMITS.includes(name)) this.limits[name] = value;
    }

    close() {
      const state = databaseOf(this);
      for (const session of state.sessions) session[Symbol.dispose]();
      if (state.authorizer) library.unregister(state.authorizer);
      api.sqlite3_close_v2(state.database);
      Object.assign(state, { database: undefined, authorizer: undefined });
    }

    [Symbol.dispose]() {
      if (this.isOpen) this.close();
    }

    prepare(sql, options) {
      const { database, settings } = databaseOf(this);
      if (typeof sql !== 'string') throw wrongType('sql', 'a string');
      const own = checked(options, { readBigInts: 'boolean', returnArrays: 'boolean', allowBareNamedParameters: 'boolean', allowUnknownNamedParameters: 'boolean' });
      const { status, statement } = library.prepare(database, sql);
      check(database, status);
      if (!statement) throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', 'The SQL query contains no statements.');
      return new StatementSync(OWN, this, statement, { ...settings, ...own });
    }

    exec(sql) {
      const { database } = databaseOf(this);
      if (typeof sql !== 'string') throw wrongType('sql', 'a string');
      check(database, library.withText(sql, (start) => api.sqlite3_exec(database, start, 0, 0, 0)));
    }

    function(name, options, run) {
      const { database } = databaseOf(this);
      const [settings, own] = typeof options === 'function' && run === undefined ? [{}, options] : [options, run ?? options];
      if (typeof name !== 'string') throw wrongType('name', 'a string');
      const { useBigIntArguments, varargs, deterministic, directOnly } = run === undefined ? {} : checked(settings, { useBigIntArguments: 'boolean', varargs: 'boolean', deterministic: 'boolean', directOnly: 'boolean' });
      if (typeof own !== 'function') throw wrongType('function', 'a function');
      const id = library.register({ call: (context, values) => answer(context, own(...argumentsOf(values, useBigIntArguments))) });
      const flags = (deterministic ? DETERMINISTIC : 0) | (directOnly ? DIRECT_ONLY : 0);
      check(database, library.withText(name, (start) => api.create_function(database, start, varargs ? -1 : own.length, flags, id)));
    }

    aggregate(name, options) {
      const { database } = databaseOf(this);
      if (typeof name !== 'string') throw wrongType('name', 'a string');
      if (typeof options !== 'object' || options === null) throw wrongType('options', 'an object');
      const { start, step, result, inverse, useBigIntArguments, varargs, deterministic, directOnly } = options;
      if (start === undefined || (typeof start === 'object' && start !== null)) throw wrongType('options.start', 'a function or a primitive value');
      if (typeof step !== 'function') throw wrongType('options.step', 'a function');
      checked(options, { result: 'function', inverse: 'function', useBigIntArguments: 'boolean', varargs: 'boolean', deterministic: 'boolean', directOnly: 'boolean' });
      const running = new Map();
      const stateOf = (context) => {
        const key = api.sqlite3_aggregate_context(context, 8);
        if (!running.has(key)) running.set(key, { value: typeof start === 'function' ? start() : start });
        return [running.get(key), key];
      };
      const advance = (run) => (context, values) => {
        const [state] = stateOf(context);
        state.value = run(state.value, ...argumentsOf(values, useBigIntArguments));
      };
      const conclude = (context) => {
        const [{ value }] = stateOf(context);
        answer(context, result ? result(value) : value);
      };
      const id = library.register({
        call: advance(step),
        inverse: inverse && advance(inverse),
        value: conclude,
        final: (context) => {
          const [, key] = stateOf(context);
          try {
            conclude(context);
          } finally {
            running.delete(key);
          }
        },
      });
      const count = varargs ? -1 : Math.max(step.length, inverse?.length ?? 0, 1) - 1;
      const flags = (deterministic ? DETERMINISTIC : 0) | (directOnly ? DIRECT_ONLY : 0);
      check(database, library.withText(name, (text) => api.create_aggregate(database, text, count, flags, id, inverse ? 1 : 0)));
    }

    location(name = 'main') {
      const { database } = databaseOf(this);
      if (typeof name !== 'string') throw wrongType('dbName', 'a string');
      return library.text(library.withText(name, (start) => api.sqlite3_db_filename(database, start))) || null;
    }

    createTagStore(capacity = DEFAULT_CAPACITY) {
      databaseOf(this);
      return new SQLTagStore(OWN, this, capacity);
    }

    createSession(options) {
      const { database, sessions } = databaseOf(this);
      const { table, db = 'main' } = checked(options, { table: 'string', db: 'string' });
      const session = library.withPointers(1, (to, at) => {
        check(database, library.withText(db, (start) => api.sqlite3session_create(database, start, to)));
        return at(0);
      });
      check(database, table === undefined ? api.sqlite3session_attach(session, 0) : library.withText(table, (start) => api.sqlite3session_attach(session, start)));
      const made = new Session(OWN, this, session);
      sessions.add(made);
      return made;
    }

    applyChangeset(changeset, options) {
      const { database } = databaseOf(this);
      if (!(changeset instanceof Uint8Array)) throw wrongType('changeset', 'a Uint8Array');
      const { filter, onConflict = () => constants.sqlite.SQLITE_CHANGESET_ABORT } = checked(options, { filter: 'function', onConflict: 'function' });
      const id = library.register({ chooses: (table) => filter(table), settles: (kind) => onConflict(kind) });
      try {
        const status = library.withBytes(changeset, (start, size) => api.apply_changes(database, size, start, id, filter ? 1 : 0));
        const thrown = library.takeThrown();
        if (thrown) throw thrown.error;
        if (status === constants.sqlite.SQLITE_CHANGESET_CONFLICT + 1) return false;
        if (status !== OK) throw Object.assign(errorWith(library.meaning(status), status), { errstr: undefined });
        return true;
      } finally {
        library.unregister(id);
      }
    }

    enableLoadExtension(allow) {
      databaseOf(this);
      if (typeof allow !== 'boolean') throw wrongType('allow', 'a boolean');
      if (allow) throw wrongState('Cannot enable extension loading because it was disabled at database creation.');
    }

    loadExtension() {
      databaseOf(this);
      throw wrongState('extension loading is not allowed');
    }

    enableDefensive(active) {
      const { database } = databaseOf(this);
      if (typeof active !== 'boolean') throw wrongType('active', 'a boolean');
      api.configure(database, DEFENSIVE, Number(active));
    }

    setAuthorizer(callback) {
      const state = databaseOf(this);
      if (callback !== null && typeof callback !== 'function') throw wrongType('callback', 'a function or null');
      if (state.authorizer) library.unregister(state.authorizer);
      state.authorizer = callback ? library.register({
        authorize: (...given) => {
          const code = callback(...given);
          if (!Number.isInteger(code)) throw new TypeError('Authorizer callback must return an integer authorization code');
          return code;
        },
      }) : 0;
      check(state.database, api.set_authorizer(state.database, state.authorizer));
    }

    serialize(name = 'main') {
      const { database } = databaseOf(this);
      if (typeof name !== 'string') throw wrongType('dbName', 'a string');
      const bytes = library.serialized(database, name);
      if (!bytes) throw errorOf(database);
      return new Uint8Array(bytes);
    }

    deserialize(bytes, options) {
      const { database } = databaseOf(this);
      if (!(bytes instanceof Uint8Array)) throw wrongType('buffer', 'a Uint8Array');
      if (!bytes.length) throw failure(TypeError, 'ERR_INVALID_ARG_VALUE', 'The "buffer" argument must not be empty.');
      const { dbName = 'main' } = checked(options, { dbName: 'string' });
      check(database, library.deserialize(database, dbName, bytes, DESERIALIZED));
    }
  }

  async function backup(source, path, options) {
    if (typeof source !== 'object' || source === null) throw wrongType('sourceDb', 'an object');
    const { database } = databaseOf(source);
    const destination = pathOf(path);
    const { rate = 100, source: from = 'main', target = 'main', progress } = checked(options, { rate: 'number', source: 'string', target: 'string', progress: 'function' });
    const { status, database: copy } = library.open(destination, OPEN.URI | OPEN.READWRITE | OPEN.CREATE);
    let running;
    try {
      check(copy, status);
      running = library.withText(`${target}\0${from}`, (start) => api.sqlite3_backup_init(copy, start, database, start + new TextEncoder().encode(target).length + 1));
      if (!running) throw errorOf(copy);
      for (;;) {
        const step = api.sqlite3_backup_step(running, rate);
        const [totalPages, remainingPages] = [api.sqlite3_backup_pagecount(running), api.sqlite3_backup_remaining(running)];
        if (step === DONE) return totalPages;
        if (step !== OK && (step & 0xff) !== 5 && (step & 0xff) !== 6) throw errorWith(library.meaning(step), step);
        progress?.({ totalPages, remainingPages });
        await new Promise((resolve) => { setTimeout(resolve); });
        databaseOf(source);
      }
    } finally {
      if (running) api.sqlite3_backup_finish(running);
      api.sqlite3_close_v2(copy);
    }
  }

  return { DatabaseSync, StatementSync, Session, Database: DatabaseSync, Statement: StatementSync, backup, constants: { ...constants.sqlite } };
}
