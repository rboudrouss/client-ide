import { concatenate } from './network/bytes.js';

const SERVER = '/usr/lib/client-ide/files';
const OPERATIONS = Object.fromEntries([
  'stat', 'lstat', 'readdir', 'read', 'write', 'mkdir', 'unlink', 'rmdir', 'rename', 'readlink', 'symlink', 'chmod', 'realpath', 'access', 'utimes', 'truncate', 'watch', 'unwatch', 'watched', 'yieldToOthers',
].map((name, i) => [name, i + 1]));
const ERRORS = { 1: 'EPERM', 2: 'ENOENT', 5: 'EIO', 12: 'ENOMEM', 13: 'EACCES', 16: 'EBUSY', 17: 'EEXIST', 18: 'EXDEV', 20: 'ENOTDIR', 21: 'EISDIR', 22: 'EINVAL', 26: 'ETXTBSY', 27: 'EFBIG', 28: 'ENOSPC', 30: 'EROFS', 36: 'ENAMETOOLONG', 38: 'ENOSYS', 39: 'ENOTEMPTY', 40: 'ELOOP', 98: 'EADDRINUSE', 99: 'EADDRNOTAVAIL', 111: 'ECONNREFUSED' };
const TYPES = { 1: 'fifo', 2: 'char', 4: 'dir', 6: 'block', 8: 'file', 10: 'symlink', 12: 'socket' };
const EVENT_ID = 0xffffffff;
const CHUNK = 1 << 20;
const CREATE = 1, EXCLUSIVE = 2, TRUNCATE = 4, APPEND = 8;
const CREATED = 0x100 | 0x80, DELETED = 0x200 | 0x40, GONE = 0x400 | 0x800 | 0x8000;

const uint32 = (value) => new Uint8Array(new Uint32Array([value]).buffer);
const uint64 = (value) => new Uint8Array(new BigUint64Array([BigInt(Math.floor(value))]).buffer);
const string = (text) => {
  const bytes = new TextEncoder().encode(text);
  return concatenate(uint32(bytes.length), bytes);
};

export class SystemError extends Error {
  constructor(code, operation, path) {
    super(`${code}: ${operation} '${path}'`);
    Object.assign(this, { code, syscall: operation, path });
  }
}

export const errorNamed = (number, operation, path) => new SystemError(ERRORS[number] ?? `E${number}`, operation, path);

class Answer {
  #view;
  #bytes;
  #offset = 0;

  constructor(bytes) {
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get done() {
    return this.#offset >= this.#bytes.length;
  }

  uint32() {
    this.#offset += 4;
    return this.#view.getUint32(this.#offset - 4, true);
  }

  uint64() {
    this.#offset += 8;
    return Number(this.#view.getBigUint64(this.#offset - 8, true));
  }

  inode() {
    this.#offset += 8;
    return this.#view.getBigUint64(this.#offset - 8, true);
  }

  rest() {
    return this.#bytes.slice(this.#offset);
  }

  string() {
    const size = this.uint32();
    this.#offset += size;
    return new TextDecoder().decode(this.#bytes.subarray(this.#offset - size, this.#offset));
  }
}

function readStatus(answer) {
  const mode = answer.uint32();
  const [uid, gid, nlink] = [answer.uint32(), answer.uint32(), answer.uint32()];
  const [ino, size, atimeMs, mtimeMs, ctimeMs] = Array.from({ length: 5 }, () => answer.uint64());
  return { type: TYPES[mode >> 12], mode, uid, gid, nlink, ino, size, atimeMs, mtimeMs, ctimeMs };
}

export class MachineFiles {
  #writer;
  #waiting = new Map();
  #watchers = new Map();
  #next = 1;

  constructor(machine) {
    const server = machine.then((vm) => vm.spawn(SERVER, [], { pty: false }));
    this.pid = server.then(({ pid }) => pid);
    this.#writer = server.then(({ stdin, stdout }) => {
      this.#read(stdout);
      return stdin.getWriter();
    });
  }

  async #read(stream) {
    let received = new Uint8Array();
    for await (const chunk of stream) {
      received = received.length ? concatenate(received, chunk) : chunk;
      while (received.length >= 4) {
        const size = 4 + new DataView(received.buffer, received.byteOffset).getUint32(0, true);
        if (received.length < size) break;
        this.#dispatch(received.slice(4, size));
        received = received.subarray(size);
      }
    }
  }

  #dispatch(bytes) {
    const answer = new Answer(bytes);
    const id = answer.uint32();
    const error = answer.uint32();
    if (id === EVENT_ID) return this.#notify(answer);
    const { resolve, reject, operation, path } = this.#waiting.get(id);
    this.#waiting.delete(id);
    return error ? reject(errorNamed(error, operation, path)) : resolve(answer);
  }

  #notify(answer) {
    while (!answer.done) {
      const watcher = this.#watchers.get(answer.uint32());
      const mask = answer.uint32();
      const name = answer.string();
      const type = mask & (DELETED | GONE) ? 'deleted' : mask & CREATED ? 'created' : 'changed';
      watcher?.forEach((listener) => listener({ type, name }));
    }
  }

  async #call(operation, path, ...parts) {
    const writer = await this.#writer;
    const id = this.#next++;
    const body = concatenate(uint32(id), uint32(OPERATIONS[operation]), ...parts);
    const answered = new Promise((resolve, reject) => this.#waiting.set(id, { resolve, reject, operation, path }));
    await writer.write(concatenate(uint32(body.length), body));
    return answered;
  }

  #on(operation, path, ...parts) {
    return this.#call(operation, path, string(path), ...parts);
  }

  stat = async (path) => readStatus(await this.#on('stat', path));
  lstat = async (path) => readStatus(await this.#on('lstat', path));
  readlink = async (path) => (await this.#on('readlink', path)).string();
  realpath = async (path) => (await this.#on('realpath', path)).string();
  unlink = async (path) => void await this.#on('unlink', path);
  rmdir = async (path) => void await this.#on('rmdir', path);
  mkdir = async (path, mode = 0o777) => void await this.#on('mkdir', path, uint32(mode));
  chmod = async (path, mode) => void await this.#on('chmod', path, uint32(mode));
  access = async (path, mode = 0) => void await this.#on('access', path, uint32(mode));
  rename = async (from, to) => void await this.#on('rename', from, string(to));
  symlink = async (target, path) => void await this.#on('symlink', path, string(target));
  truncate = async (path, size = 0) => void await this.#on('truncate', path, uint64(size));
  utimes = async (path, atimeMs, mtimeMs) => void await this.#on('utimes', path, uint64(atimeMs), uint64(mtimeMs));

  yieldToOthers = async (pid) => void await this.#call('yieldToOthers', `/proc/${pid}`, uint32(pid));

  async watched(path) {
    const answer = await this.#on('watched', path);
    const device = answer.uint64();
    const inodes = [];
    while (!answer.done) inodes.push(answer.inode());
    return { device, inodes };
  }

  async readdir(path) {
    const answer = await this.#on('readdir', path);
    const entries = [];
    while (!answer.done) entries.push({ type: TYPES[answer.uint32()], name: answer.string() });
    return entries;
  }

  async read(path, offset = 0, size = Infinity) {
    const chunks = [];
    while (size > 0) {
      const wanted = Math.min(size, CHUNK);
      const chunk = await this.#readChunk(path, offset, wanted);
      chunks.push(chunk);
      offset += chunk.length;
      size -= chunk.length;
      if (chunk.length < wanted) break;
    }
    return chunks.length === 1 ? chunks[0] : concatenate(...chunks);
  }

  async #readChunk(path, offset, size) {
    const answer = await this.#on('read', path, uint64(offset), uint32(size));
    return answer.rest();
  }

  async write(path, data, { create = true, exclusive = false, truncate = true, append = false, mode = 0o666, offset = 0 } = {}) {
    let flags = (create ? CREATE : 0) | (exclusive ? EXCLUSIVE : 0) | (truncate ? TRUNCATE : 0) | (append ? APPEND : 0);
    let start = 0;
    do {
      const chunk = data.subarray(start, start + CHUNK);
      await this.#on('write', path, uint32(flags), uint32(mode), uint64(offset + start), chunk);
      flags &= ~(EXCLUSIVE | TRUNCATE);
      start += CHUNK;
    } while (start < data.length);
  }

  async watch(path, listener) {
    const id = (await this.#on('watch', path)).uint32();
    const listeners = this.#watchers.get(id) ?? new Set();
    this.#watchers.set(id, listeners.add(listener));
    return () => {
      listeners.delete(listener);
      if (listeners.size || !this.#watchers.delete(id)) return;
      this.#call('unwatch', path, uint32(id)).catch(() => {});
    };
  }
}
