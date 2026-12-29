import { resolve } from '@jspm/core/nodelibs/path';
import { EXCLUSIVE, Lock, lockTableOfOne, NONE, SHARED } from './locks.js';

export const OPEN = { READONLY: 1, READWRITE: 2, CREATE: 4, EXCLUSIVE: 16, URI: 64, MEMORY: 128, MAIN_DB: 256, MAIN_JOURNAL: 2048, WAL: 0x80000 };
const [OK, BUSY, IOERR, CANTOPEN] = [0, 5, 10, 14];
const [WRITABLE, ACCESS_READWRITE] = [2, 1];
const BLOCK = 1 << 16;
const MOST_BLOCKS = 1024;
const MOST_PENDING = 1 << 26;
const [WRITE_VERSION, READ_VERSION, ROLLBACK_JOURNAL, WRITE_AHEAD_LOG] = [18, 19, 1, 2];
const LIVE_JOURNAL = 2000;
const FRESH = 10;
const JOURNAL = /-(?:journal|wal)$/;

class MemoryFile {
  #bytes;
  size;

  constructor(content = new Uint8Array(), keep = undefined) {
    this.#bytes = content;
    this.size = content.length;
    this.keep = keep;
  }

  read(to, offset) {
    const part = this.#bytes.subarray(offset, Math.min(this.size, offset + to.length));
    to.set(part);
    return part.length;
  }

  write(from, offset) {
    const end = offset + from.length;
    if (end > this.#bytes.length) {
      const larger = new Uint8Array(Math.max(end, this.#bytes.length * 2, BLOCK));
      larger.set(this.#bytes.subarray(0, this.size));
      this.#bytes = larger;
    }
    if (offset > this.size) this.#bytes.fill(0, this.size, offset);
    this.#bytes.set(from, offset);
    this.size = Math.max(this.size, end);
    this.keep?.write(from.slice(), offset);
  }

  truncate(size) {
    if (size > this.size) this.#bytes.fill(0, this.size, Math.min(size, this.#bytes.length));
    this.size = Math.min(size, this.#bytes.length);
    this.keep?.truncate(size);
  }

  sync() {}

  close() {}
}

class DatabaseFile {
  #bridge;
  #blocks = new Map();
  #dirty = new Map();
  #pending = 0;
  #version;
  #kept = 0;
  #readable = 0;
  #lock;
  #changes;
  #calls;
  #seenAt;
  #release;
  size = 0;

  constructor(bridge, path, { seen, lock, isLogged, isWritable, release }) {
    this.#bridge = bridge;
    this.#lock = lock;
    this.#release = release;
    Object.assign(this, { path, isLogged, isWritable });
    this.#see(seen);
  }

  #ask(method, ...args) {
    const others = this.#bridge.calls - this.#calls;
    const result = this.#bridge.callSync(method, args);
    this.#calls = this.#bridge.calls - others;
    return result;
  }

  #see({ size, version, journalAge }) {
    if (version !== this.#version) this.#blocks.clear();
    Object.assign(this, { size, journalAge });
    this.#kept = this.#readable = size;
    this.#version = version;
    this.#changes = this.#lock.changes;
    this.#calls = this.#bridge.calls;
    this.#seenAt = performance.now();
  }

  get #isFresh() {
    return this.isLogged || (this.#changes === this.#lock.changes && this.#calls === this.#bridge.calls && performance.now() - this.#seenAt < FRESH);
  }

  lock(level) {
    const before = this.#lock.level;
    if (level <= before) return OK;
    if (!this.#lock.acquire(level)) return BUSY;
    if (before !== NONE || this.#isFresh) return OK;
    try {
      this.#see(this.#ask('databaseSnapshot', this.path));
      return OK;
    } catch (error) {
      this.#lock.release();
      throw error;
    }
  }

  unlock(level) {
    if (this.#lock.level > SHARED) this.sync();
    if (level < this.#lock.level) this.#lock.release(level);
  }

  get isReserved() {
    return this.journalAge < LIVE_JOURNAL || this.#lock.isReserved;
  }

  #block(index) {
    const known = this.#blocks.get(index);
    if (known) return known;
    if (this.#blocks.size >= MOST_BLOCKS && !this.#dirty.size) this.#blocks.clear();
    const block = new Uint8Array(BLOCK);
    if (index * BLOCK < this.#readable) block.set(this.#ask('read', this.path, index * BLOCK, BLOCK));
    if (!index && !this.isLogged && block[READ_VERSION] === WRITE_AHEAD_LOG) block.fill(ROLLBACK_JOURNAL, WRITE_VERSION, READ_VERSION + 1);
    this.#blocks.set(index, block);
    return block;
  }

  * #parts(size, offset) {
    for (let done = 0; done < size;) {
      const start = (offset + done) % BLOCK;
      const length = Math.min(size - done, BLOCK - start);
      yield [this.#block((offset + done - start) / BLOCK).subarray(start, start + length), done];
      done += length;
    }
  }

  read(to, offset) {
    const size = Math.max(0, Math.min(to.length, this.size - offset));
    for (const [part, at] of this.#parts(size, offset)) to.set(part, at);
    return size;
  }

  write(from, offset) {
    for (const [part, at] of this.#parts(from.length, offset)) part.set(from.subarray(at, at + part.length));
    if (!this.#dirty.has(offset)) this.#pending += from.length;
    this.#dirty.set(offset, from.length);
    this.size = Math.max(this.size, offset + from.length);
    if (this.#pending > MOST_PENDING) this.sync();
  }

  truncate(size) {
    if (size % BLOCK && size < this.#readable) this.#block(Math.floor(size / BLOCK)).fill(0, size % BLOCK);
    this.size = size;
    this.#readable = Math.min(this.#readable, size);
    for (const offset of this.#dirty.keys()) if (offset >= size) this.#dirty.delete(offset);
    for (const index of this.#blocks.keys()) if (index * BLOCK >= size) this.#blocks.delete(index);
  }

  sync() {
    if (!this.#dirty.size && this.size >= this.#kept) return;
    const parts = [];
    for (const [offset, size] of [...this.#dirty].sort(([first], [second]) => first - second)) {
      const last = parts.at(-1);
      if (last && last[0] + last[1] === offset) last[1] += size;
      else parts.push([offset, size]);
    }
    const written = parts.map(([offset, size]) => {
      const bytes = new Uint8Array(size);
      this.read(bytes, offset);
      return [offset, bytes];
    });
    const { size, version } = this.#ask('databaseCommit', this.path, this.size, this.size < this.#kept, written);
    this.#dirty.clear();
    this.#pending = 0;
    this.#kept = this.#readable = size;
    this.#version = version;
    this.#changes = this.#lock.change();
    this.#seenAt = performance.now();
  }

  close() {
    this.unlock(NONE);
    this.#release();
  }
}

export class Storage {
  #bridge;
  #process;
  #locks;
  #files = new Map();
  #inMemory = new Map();
  #logs = new Map();
  #next = 1;
  #pause = new Int32Array(new SharedArrayBuffer(4));

  constructor({ bridge, process, databaseLocks }) {
    this.#bridge = bridge;
    this.#locks = databaseLocks;
    this.#process = process;
  }

  #ask(method, ...args) {
    try {
      return this.#bridge.callSync(method, args);
    } catch {
      return undefined;
    }
  }

  #add(file) {
    this.#files.set(this.#next, file);
    return this.#next++;
  }

  #through(path) {
    return {
      write: (data, offset) => this.#bridge.post('write', [path, data, { create: true, truncate: false, offset }]),
      truncate: (size) => this.#bridge.post('truncate', [path, size]),
    };
  }

  #openInMemory(path, flags) {
    const known = this.#inMemory.get(path);
    if (known) return known;
    const content = this.#ask('stat', path)?.size ? this.#ask('read', path) : undefined;
    const isKept = content || flags & OPEN.WAL;
    const file = new MemoryFile(content, isKept ? this.#through(path) : undefined);
    if (path) this.#inMemory.set(path, file);
    return file;
  }

  #logOf(path, seen) {
    const lock = new Lock(this.#locks, seen);
    if (!lock.acquire(EXCLUSIVE)) {
      this.#bridge.post('databaseClose', [path, seen.seat]);
      return undefined;
    }
    const log = { seen, users: 0, locks: lockTableOfOne() };
    log.release = (seat) => {
      log.locks.close(path, seat);
      if (--log.users) return;
      this.#logs.delete(path);
      this.#bridge.post('databaseClose', [path, seen.seat]);
    };
    this.#logs.set(path, log);
    return log;
  }

  #connect(path, isCreated) {
    const seen = this.#logs.has(path) ? undefined : this.#bridge.callSync('databaseOpen', [path, isCreated]);
    if (seen?.status) return seen;
    if (seen && !seen.hasLog) {
      const release = () => this.#bridge.post('databaseClose', [path, seen.seat]);
      return { file: new DatabaseFile(this.#bridge, path, { seen, lock: new Lock(this.#locks, seen), isWritable: seen.isWritable, release }) };
    }
    const log = this.#logs.get(path) ?? this.#logOf(path, seen);
    if (!log) return { status: BUSY };
    log.users++;
    const place = log.locks.open(path);
    return { file: new DatabaseFile(this.#bridge, path, { seen: log.seen, lock: new Lock(log.locks.words, place), isLogged: true, isWritable: log.seen.isWritable, release: () => log.release(place.seat) }) };
  }

  open(path, flags) {
    if (!path || !(flags & OPEN.MAIN_DB)) return { id: this.#add(path ? this.#openInMemory(path, flags) : new MemoryFile()), flags };
    try {
      const { file, status } = this.#connect(path, Boolean(flags & OPEN.CREATE));
      if (status) return { status };
      const isWritable = flags & OPEN.READWRITE && file.isWritable;
      return { id: this.#add(file), flags: isWritable ? flags : (flags & ~(OPEN.READWRITE | OPEN.CREATE)) | OPEN.READONLY };
    } catch {
      return { status: CANTOPEN };
    }
  }

  #isAllowed(path, mode) {
    try {
      this.#bridge.callSync('access', [path, mode]);
      return true;
    } catch {
      return false;
    }
  }

  #databaseOf(path) {
    const name = path.replace(JOURNAL, '');
    return path === name ? undefined : [...this.#files.values()].find((file) => file.path === name);
  }

  access(path, flags) {
    if (this.#inMemory.has(path)) return true;
    const database = this.#databaseOf(path);
    if (database && !database.isLogged) return path.endsWith('-journal') && database.journalAge !== undefined;
    return this.#isAllowed(path, flags === ACCESS_READWRITE ? WRITABLE : 0);
  }

  remove(path) {
    const file = this.#inMemory.get(path);
    this.#inMemory.delete(path);
    if (file && !file.keep) return OK;
    this.#ask('unlink', path);
    const database = this.#databaseOf(path);
    if (database) database.journalAge = undefined;
    return OK;
  }

  imports({ view, text, setInteger, writeText }) {
    const opened = (id) => this.#files.get(id);
    const attempt = (run, wrong = IOERR) => {
      try {
        return run() ?? OK;
      } catch (error) {
        return error.status ?? wrong;
      }
    };
    return {
      open: (name, flags, to) => {
        const { id, flags: actual, status } = this.open(name && text(name), flags);
        if (id) setInteger(to, actual);
        return id ?? -status;
      },
      close: (id) => attempt(() => {
        opened(id).close();
        this.#files.delete(id);
      }),
      read: (id, to, size, offset) => attempt(() => opened(id).read(view(to, size), offset), -1),
      write: (id, from, size, offset) => attempt(() => opened(id).write(view(from, size), offset)),
      truncate: (id, size) => attempt(() => opened(id).truncate(size)),
      sync: (id) => attempt(() => opened(id).sync()),
      size: (id) => opened(id).size,
      lock: (id, level) => attempt(() => opened(id).lock(level)),
      unlock: (id, level) => attempt(() => opened(id).unlock(level)),
      isReserved: (id) => Number(opened(id).isReserved),
      hasLog: (id) => Number(Boolean(opened(id).isLogged)),
      remove: (name) => this.remove(text(name)),
      access: (name, flags) => Number(this.access(text(name), flags)),
      resolve: (name, to, size) => (writeText(resolve(this.#process.cwd(), text(name)), to, size) ? OK : CANTOPEN),
      sleep: (microseconds) => { Atomics.wait(this.#pause, 0, 0, microseconds / 1000); },
      now: () => Date.now(),
      offset: (seconds) => -60 * new Date(seconds * 1000).getTimezoneOffset(),
    };
  }
}
