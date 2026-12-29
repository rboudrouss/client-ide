import { Buffer } from './buffer.js';
import EventEmitter from '@jspm/core/nodelibs/events';
import { Readable, Writable } from '@jspm/core/nodelibs/stream';
import { fileURLToPath } from '@jspm/core/nodelibs/url';
import { isAbsolute, resolve } from '@jspm/core/nodelibs/path';

const FORMATS = { file: 0o100000, dir: 0o040000, symlink: 0o120000, char: 0o020000, block: 0o060000, fifo: 0o010000, socket: 0o140000 };
const constants = {
  F_OK: 0, X_OK: 1, W_OK: 2, R_OK: 4, O_RDONLY: 0, O_WRONLY: 1, O_RDWR: 2, O_CREAT: 0o100, O_EXCL: 0o200, O_TRUNC: 0o1000, O_APPEND: 0o2000,
  COPYFILE_EXCL: 1, COPYFILE_FICLONE: 2, COPYFILE_FICLONE_FORCE: 4, UV_FS_O_FILEMAP: 0,
  S_IFMT: 0o170000, S_IFREG: FORMATS.file, S_IFDIR: FORMATS.dir, S_IFLNK: FORMATS.symlink, S_IFCHR: FORMATS.char, S_IFBLK: FORMATS.block, S_IFIFO: FORMATS.fifo, S_IFSOCK: FORMATS.socket,
  S_IRWXU: 0o700, S_IRUSR: 0o400, S_IWUSR: 0o200, S_IXUSR: 0o100, S_IRWXG: 0o070, S_IRGRP: 0o040, S_IWGRP: 0o020, S_IXGRP: 0o010, S_IRWXO: 0o007, S_IROTH: 0o004, S_IWOTH: 0o002, S_IXOTH: 0o001,
};

class Typed {
  #type;

  constructor(type) {
    this.#type = type;
  }

  isFile = () => this.#type === 'file';
  isDirectory = () => this.#type === 'dir';
  isSymbolicLink = () => this.#type === 'symlink';
  isFIFO = () => this.#type === 'fifo';
  isSocket = () => this.#type === 'socket';
  isCharacterDevice = () => this.#type === 'char';
  isBlockDevice = () => this.#type === 'block';
}

class Stats extends Typed {
  constructor({ type, ...numbers }, bigint) {
    super(type);
    const { atimeMs, mtimeMs, ctimeMs, size } = numbers;
    const all = { dev: 1, rdev: 0, blksize: 4096, blocks: Math.ceil(size / 512), ...numbers, birthtimeMs: ctimeMs };
    if (bigint) {
      for (const [name, value] of Object.entries(all)) this[name] = BigInt(Math.floor(value));
      for (const name of ['atime', 'mtime', 'ctime', 'birthtime']) this[`${name}Ns`] = this[`${name}Ms`] * 1_000_000n;
    } else {
      Object.assign(this, all);
    }
    Object.assign(this, { atime: new Date(atimeMs), mtime: new Date(mtimeMs), ctime: new Date(ctimeMs), birthtime: new Date(ctimeMs) });
  }
}

class Dirent extends Typed {
  constructor(name, type, parentPath) {
    super(type);
    Object.assign(this, { name, parentPath, path: parentPath });
  }
}

const MOST_POSTED = 64 << 10;
const MISSING = ['ENOENT', 'ENOTDIR'];
const failure = (code, description, syscall, path) => Object.assign(new Error(`${code}: ${description}, ${syscall} '${path}'`), { code, syscall, path });
const join = (directory, name) => `${directory === '/' ? '' : directory}/${name}`;
const optionsOf = (options) => (typeof options === 'string' ? { encoding: options } : options ?? {});
const decode = (bytes, encoding) => {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return encoding && encoding !== 'buffer' ? buffer.toString(encoding) : buffer;
};
const encode = (data, encoding) => {
  if (typeof data === 'string') return Buffer.from(data, encoding ?? 'utf8');
  return ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : Buffer.from(String(data));
};
const plain = (bytes) => new Uint8Array(bytes);
const milliseconds = (time) => (time instanceof Date ? time.getTime() : Number(time) * 1000);

function writeFlags(flag = 'w') {
  if (typeof flag === 'number') {
    return { read: (flag & 3) !== constants.O_WRONLY, write: (flag & 3) !== 0, create: Boolean(flag & constants.O_CREAT), exclusive: Boolean(flag & constants.O_EXCL), truncate: Boolean(flag & constants.O_TRUNC), append: Boolean(flag & constants.O_APPEND) };
  }
  const [mode] = flag;
  return { read: mode === 'r' || flag.includes('+'), write: mode !== 'r' || flag.includes('+'), create: mode !== 'r', exclusive: flag.includes('x'), truncate: mode === 'w', append: mode === 'a' };
}

export function createFs({ bridge, process, activity, timers }) {
  const opened = new Map();
  let nextDescriptor = 20;

  const toPath = (path) => {
    const text = path instanceof URL || path?.protocol === 'file:' ? fileURLToPath(path.href) : String(path);
    return isAbsolute(text) ? text : resolve(process.cwd(), text);
  };
  const outputs = { 1: process.stdout, 2: process.stderr };
  const descriptor = (fd) => {
    const file = opened.get(fd?.fd ?? fd);
    if (!file) throw Object.assign(new Error('EBADF: bad file descriptor'), { code: 'EBADF' });
    return file;
  };
  const tty = (fd) => process[['stdin', 'stdout', 'stderr'][fd]].isTTY;
  const target = (file) => (typeof file === 'number' || file?.fd ? descriptor(file).path : toPath(file));

  const operations = {
    * stat(path, { bigint, throwIfNoEntry = true } = {}) {
      return yield* status('stat', path, bigint, throwIfNoEntry);
    },
    * lstat(path, { bigint, throwIfNoEntry = true } = {}) {
      return yield* status('lstat', path, bigint, throwIfNoEntry);
    },
    * fstat(fd, options) {
      if (fd <= 2) return new Stats({ type: tty(fd) ? 'char' : 'fifo', mode: 0o620, size: 0, atimeMs: 0, mtimeMs: 0, ctimeMs: 0 }, options?.bigint);
      return yield* operations.stat(descriptor(fd).path, options);
    },
    * readFile(file, options) {
      const { encoding } = optionsOf(options);
      const isInput = file === 0 || file === '/dev/stdin';
      return decode(yield isInput ? ['readInput'] : ['read', target(file)], encoding);
    },
    * writeFile(file, data, options) {
      const { encoding, mode, flag } = optionsOf(options);
      yield ['write', target(file), plain(encode(data, encoding)), { mode, ...writeFlags(flag) }];
    },
    * appendFile(file, data, options) {
      yield* operations.writeFile(file, data, { ...optionsOf(options), flag: 'a' });
    },
    * readdir(path, options) {
      const { withFileTypes, recursive } = optionsOf(options);
      const root = toPath(path);
      const found = [];
      const directories = [root];
      for (const directory of directories) {
        for (const { name, type } of yield ['readdir', directory]) {
          const relative = join(directory, name).slice(root === '/' ? 1 : root.length + 1);
          found.push(withFileTypes ? new Dirent(name, type, directory) : relative);
          if (recursive && type === 'dir') directories.push(join(directory, name));
        }
      }
      return found;
    },
    * mkdir(path, options) {
      const { recursive, mode } = typeof options === 'object' && options ? options : { mode: options };
      const wanted = toPath(path);
      if (!recursive) return void (yield ['mkdir', wanted, mode ?? undefined]);
      const missing = [];
      for (let directory = wanted; !(yield* exists(directory)); directory = resolve(directory, '..')) missing.unshift(directory);
      for (const directory of missing) yield* ignoring(['EEXIST'], ['mkdir', directory, mode ?? undefined]);
      return missing[0];
    },
    * mkdtemp(prefix) {
      const path = `${toPath(prefix)}${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;
      yield ['mkdir', path, 0o700];
      return path;
    },
    * rmdir(path, { recursive } = {}) {
      if (recursive) yield* operations.rm(path, { recursive });
      else yield ['rmdir', toPath(path)];
    },
    * unlink(path) {
      yield ['unlink', toPath(path)];
    },
    * rm(path, { recursive, force } = {}) {
      const wanted = toPath(path);
      const { type } = force ? (yield* ignoring(MISSING, ['lstat', wanted])) ?? {} : yield ['lstat', wanted];
      if (!type) return;
      if (type !== 'dir') yield ['unlink', wanted];
      else if (!recursive) throw failure('ERR_FS_EISDIR', 'Path is a directory', 'rm', wanted);
      else {
        for (const { name } of yield ['readdir', wanted]) yield* operations.rm(join(wanted, name), { recursive });
        yield ['rmdir', wanted];
      }
    },
    * rename(from, to) {
      yield ['rename', toPath(from), toPath(to)];
    },
    * copyFile(from, to, mode = 0) {
      const { mode: permissions } = yield ['stat', toPath(from)];
      yield ['write', toPath(to), yield ['read', toPath(from)], { mode: permissions & 0o777, exclusive: Boolean(mode & constants.COPYFILE_EXCL) }];
    },
    * cp(from, to, options = {}) {
      const { type } = yield ['stat', toPath(from)];
      if (type !== 'dir') return yield* operations.copyFile(from, to);
      yield* operations.mkdir(to, { recursive: true });
      for (const { name } of yield ['readdir', toPath(from)]) yield* operations.cp(join(toPath(from), name), join(toPath(to), name), options);
      return undefined;
    },
    * access(path, mode) {
      yield ['access', toPath(path), mode];
    },
    * readlink(path) {
      return yield ['readlink', toPath(path)];
    },
    * realpath(path) {
      return yield ['realpath', toPath(path)];
    },
    * symlink(link, path) {
      yield ['symlink', String(link), toPath(path)];
    },
    * chmod(path, mode) {
      yield ['chmod', target(path), typeof mode === 'string' ? parseInt(mode, 8) : mode];
    },
    * truncate(path, size) {
      yield ['truncate', target(path), size];
    },
    * utimes(path, atime, mtime) {
      yield ['utimes', target(path), milliseconds(atime), milliseconds(mtime)];
    },
    * open(path, flag = 'r', mode = 0o666) {
      const file = { path: toPath(path), position: 0, ...writeFlags(flag) };
      if (file.create) yield ['write', file.path, new Uint8Array(), { mode, create: true, exclusive: file.exclusive, truncate: file.truncate }];
      else yield ['access', file.path, file.write ? constants.W_OK : constants.R_OK];
      opened.set(nextDescriptor, file);
      return nextDescriptor++;
    },
    * close(fd) {
      const { hasPosted } = descriptor(fd);
      opened.delete(fd);
      if (hasPosted) yield ['settled'];
    },
    * read(fd, buffer, offset, length, position) {
      const file = fd === 0 ? { position: 0 } : descriptor(fd);
      const { buffer: into = buffer, offset: start = 0, length: size = into.byteLength - start, position: from } = offset !== null && typeof offset === 'object' ? offset : { offset: offset ?? 0, length, position };
      const at = typeof from === 'number' || typeof from === 'bigint' ? Number(from) : file.position;
      const bytes = yield fd === 0 ? ['readInput', size] : ['read', file.path, at, size];
      new Uint8Array(into.buffer, into.byteOffset, into.byteLength).set(bytes, start);
      if (at === file.position) file.position += bytes.length;
      return bytes.length;
    },
    * write(fd, data, offset, length, position) {
      const file = outputs[fd] ? undefined : descriptor(fd);
      const isText = typeof data === 'string';
      const bytes = isText ? encode(data, length) : encode(data).subarray(offset ?? 0, (offset ?? 0) + (length ?? Infinity));
      if (!file) {
        outputs[fd].print(plain(bytes));
        return bytes.length;
      }
      const from = isText ? offset : position;
      const at = typeof from === 'number' ? from : file.position;
      yield ['write', file.path, plain(bytes), { create: false, truncate: false, append: file.append, offset: at }];
      if (typeof from !== 'number') file.position += bytes.length;
      return bytes.length;
    },
    * readv(fd, buffers, position) {
      let count = 0;
      for (const buffer of buffers) {
        const size = yield* operations.read(fd, buffer, 0, buffer.byteLength, typeof position === 'number' ? position + count : null);
        count += size;
        if (size < buffer.byteLength) break;
      }
      return count;
    },
    * writev(fd, buffers, position) {
      return yield* operations.write(fd, Buffer.concat(buffers.map((buffer) => encode(buffer))), 0, undefined, position);
    },
    * statfs() {
      return { type: 0xef53, bsize: 4096, blocks: 2 ** 23, bfree: 2 ** 22, bavail: 2 ** 22, files: 2 ** 21, ffree: 2 ** 20 };
    },
    * fsync() {},
  };
  operations.fdatasync = operations.fsync;
  operations.ftruncate = operations.truncate;
  operations.futimes = operations.lutimes = operations.utimes;
  operations.fchmod = operations.chmod;
  operations.chown = operations.lchown = operations.fchown = operations.fsync;

  function* status(operation, path, bigint, throwIfNoEntry) {
    const wanted = [operation, toPath(path)];
    const found = throwIfNoEntry ? yield wanted : yield* ignoring(MISSING, wanted);
    return found && new Stats(found, bigint);
  }

  function* ignoring(codes, request) {
    try {
      return yield request;
    } catch (error) {
      if (!codes.includes(error.code)) throw error;
      return undefined;
    }
  }

  function* exists(path) {
    return Boolean(yield* ignoring(MISSING, ['stat', path]));
  }

  const runSync = (operation) => {
    let step = operation.next();
    while (!step.done) {
      const [method, ...args] = step.value;
      let result;
      try {
        result = bridge.callSync(method, args);
      } catch (error) {
        step = operation.throw(error);
        continue;
      }
      step = operation.next(result);
    }
    return step.value;
  };

  const run = async (operation) => {
    let step = operation.next();
    while (!step.done) {
      const [method, ...args] = step.value;
      let result;
      try {
        result = await bridge.call(method, args);
      } catch (error) {
        step = operation.throw(error);
        continue;
      }
      step = operation.next(result);
    }
    return step.value;
  };

  const fs = { constants, ...constants, Stats, Dirent };
  const promises = { constants };
  for (const [name, operation] of Object.entries(operations)) {
    fs[`${name}Sync`] = (...args) => runSync(operation(...args));
    const start = async (...args) => run(operation(...args));
    promises[name] = start;
    fs[name] = (...args) => {
      const callback = args.pop();
      if (typeof callback !== 'function') throw new TypeError(`fs.${name}: the callback must be a function`);
      start(...args).then((result) => callback(null, result), callback);
    };
  }
  const { writeSync } = fs;
  fs.writeSync = (fd, data, ...rest) => {
    const file = opened.get(fd);
    if (!file || !file.hasWritten || data.length > MOST_POSTED) {
      const count = writeSync(fd, data, ...rest);
      if (file) file.hasWritten = true;
      return count;
    }
    const operation = operations.write(fd, data, ...rest);
    const [method, ...args] = operation.next().value;
    bridge.post(method, args);
    file.hasPosted = true;
    return operation.next().value;
  };
  const withBuffer = (name, property) => {
    const plainCall = fs[name];
    fs[name] = (fd, buffer, ...rest) => {
      const callback = rest.pop();
      plainCall(fd, buffer, ...rest, (error, count) => callback(error, count, buffer));
    };
    fs[name][Symbol.for('nodejs.util.promisify.custom')] = async (fd, buffer, ...rest) => ({ [property]: await promises[name](fd, buffer, ...rest), buffer });
  };
  withBuffer('read', 'bytesRead');
  withBuffer('write', 'bytesWritten');
  withBuffer('readv', 'bytesRead');
  withBuffer('writev', 'bytesWritten');

  fs.realpath.native = fs.realpath;
  fs.realpathSync.native = fs.realpathSync;
  fs.existsSync = (path) => {
    try {
      return runSync(exists(toPath(path)));
    } catch {
      return false;
    }
  };
  fs.exists = (path, callback) => run(exists(toPath(path))).then(callback, () => callback(false));
  fs.exists[Symbol.for('nodejs.util.promisify.custom')] = (path) => run(exists(toPath(path)));

  class FileHandle {
    constructor(fd) {
      this.fd = fd;
    }

    close = () => promises.close(this.fd);
    stat = (options) => promises.fstat(this.fd, options);
    readFile = (options) => promises.readFile(this.fd, options);
    writeFile = (data, options) => promises.writeFile(this.fd, data, options);
    appendFile = (data, options) => promises.appendFile(this.fd, data, options);
    truncate = (size) => promises.truncate(this.fd, size);
    sync = async () => {};
    datasync = async () => {};
    read = async (buffer, ...rest) => ({ bytesRead: await promises.read(this.fd, buffer, ...rest), buffer });
    write = async (buffer, ...rest) => ({ bytesWritten: await promises.write(this.fd, buffer, ...rest), buffer });
    readv = async (buffers, ...rest) => ({ bytesRead: await promises.readv(this.fd, buffers, ...rest), buffers });
    writev = async (buffers, ...rest) => ({ bytesWritten: await promises.writev(this.fd, buffers, ...rest), buffers });
    chmod = (mode) => promises.fchmod(this.fd, mode);
    chown = async () => {};
    utimes = (atime, mtime) => promises.futimes(this.fd, atime, mtime);
    createReadStream = (options) => fs.createReadStream('', { ...options, fd: this.fd });
    createWriteStream = (options) => fs.createWriteStream('', { ...options, fd: this.fd });
    [Symbol.asyncDispose] = () => this.close();
  }
  const { open } = promises;
  promises.open = async (...args) => new FileHandle(await open(...args));

  class Directory {
    #entries;

    constructor(path, entries) {
      this.path = path;
      this.#entries = entries;
    }

    read = async () => this.#entries.shift() ?? null;
    readSync = () => this.#entries.shift() ?? null;
    close = async () => {};
    closeSync() {}
    async* [Symbol.asyncIterator]() {
      while (this.#entries.length) yield this.#entries.shift();
    }
  }
  promises.opendir = async (path) => new Directory(path, await promises.readdir(path, { withFileTypes: true }));
  fs.opendirSync = (path) => new Directory(path, fs.readdirSync(path, { withFileTypes: true }));
  fs.opendir = (path, ...rest) => promises.opendir(path).then((directory) => rest.at(-1)(null, directory), rest.at(-1));

  class ReadStream extends Readable {
    constructor(path, options) {
      const { encoding, start = 0, end = Infinity, highWaterMark = 256 << 10, fd } = optionsOf(options);
      let position = start;
      let descriptorNumber = fd?.fd ?? fd;
      super({
        encoding,
        highWaterMark,
        construct: (callback) => (descriptorNumber === undefined
          ? promises.open(path, 'r').then((handle) => { descriptorNumber = handle.fd; this.fd = handle.fd; this.emit('open', handle.fd); callback(); }, callback)
          : callback()),
        read: (size) => {
          const buffer = Buffer.alloc(Math.max(0, Math.min(size, end + 1 - position)));
          promises.read(descriptorNumber, buffer, 0, buffer.length, position).then((count) => {
            position += count;
            this.bytesRead = position - start;
            this.push(count ? buffer.subarray(0, count) : null);
          }, (error) => this.destroy(error));
        },
        destroy: (error, callback) => {
          opened.delete(descriptorNumber);
          callback(error);
        },
      });
      this.path = path;
    }
  }

  class WriteStream extends Writable {
    constructor(path, options) {
      const { encoding = 'utf8', flags = 'w', mode, start, fd } = optionsOf(options);
      let descriptorNumber = fd?.fd ?? fd;
      super({
        defaultEncoding: encoding,
        construct: (callback) => (descriptorNumber === undefined
          ? promises.open(path, flags, mode).then((handle) => {
            descriptorNumber = handle.fd;
            this.fd = handle.fd;
            if (start) opened.get(handle.fd).position = start;
            this.emit('open', handle.fd);
            callback();
          }, callback)
          : callback()),
        write: (chunk, _, callback) => promises.write(descriptorNumber, chunk).then((count) => {
          this.bytesWritten += count;
          callback();
        }, callback),
        destroy: (error, callback) => {
          opened.delete(descriptorNumber);
          callback(error);
        },
      });
      this.path = path;
      this.bytesWritten = 0;
    }

    close(callback) {
      this.end(callback);
    }
  }
  Object.assign(fs, { ReadStream, WriteStream });
  fs.createReadStream = (path, options) => new ReadStream(path, options);
  fs.createWriteStream = (path, options) => new WriteStream(path, options);

  class FSWatcher extends EventEmitter {
    #id = crypto.randomUUID();
    #closed = false;
    #release = activity.hold();

    constructor(path) {
      super();
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data: { type, name } }) => !this.#closed && this.emit('change', type === 'changed' ? 'change' : 'rename', name);
      bridge.call('watch', [this.#id, toPath(path), port2], [port2]).catch((error) => this.emit('error', error));
    }

    close() {
      this.#closed = true;
      this.#release();
      bridge.call('unwatch', [this.#id]);
      this.emit('close');
    }

    ref = () => this;
    unref = () => {
      this.#release();
      return this;
    };
  }
  fs.FSWatcher = FSWatcher;
  fs.watch = (path, options, listener = options) => {
    const watcher = new FSWatcher(path);
    if (typeof listener === 'function') watcher.on('change', listener);
    return watcher;
  };
  promises.watch = async function* watch(path) {
    const watcher = fs.watch(path);
    const events = [];
    let wake;
    watcher.on('change', (eventType, filename) => { events.push({ eventType, filename }); wake?.(); });
    try {
      for (;;) {
        if (!events.length) await new Promise((woken) => { wake = woken; });
        yield events.shift();
      }
    } finally {
      watcher.close();
    }
  };

  const polled = new Map();
  fs.watchFile = (path, options, listener = options) => {
    const { interval = 5007 } = typeof options === 'object' ? options : {};
    let previous;
    const poll = async () => {
      const current = await promises.stat(path).catch(() => new Stats({ type: undefined, size: 0, mtimeMs: 0, atimeMs: 0, ctimeMs: 0 }));
      if (previous && previous.mtimeMs !== current.mtimeMs) listener(current, previous);
      previous = current;
    };
    poll();
    polled.set(path, [...polled.get(path) ?? [], timers.setInterval(poll, interval)]);
  };
  fs.unwatchFile = (path) => {
    polled.get(path)?.forEach((timer) => timer.close());
    polled.delete(path);
  };

  fs.promises = promises;
  return fs;
}
