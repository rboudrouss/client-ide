import { basename, dirname } from '@jspm/core/nodelibs/path';
import { inodeInMachine } from './inodes.js';
import { resolveInProject } from './project-paths.js';
import { EMPTYING } from './seen.js';

const USER = 1000;
const [FIRST, END] = [256, 500];
const CURRENT_DIRECTORY = '.';
const BLOCK = 512;
const PAGE = 4096;
const FILE_SYSTEM = 0x01021997;
const [READABLE, WRITABLE, EXECUTABLE] = [4, 2, 1];
const FORMATS = { file: 0o100000, dir: 0o040000, symlink: 0o120000 };
const WASI_TYPES = { dir: 3, file: 4, symlink: 7 };
const [NOW, UNCHANGED] = [-1n, -2n];
const [EIO, EBADF, EAGAIN, EACCES, EEXIST, ENOTDIR, EISDIR, EINVAL, ENAMETOOLONG, ELOOP, ENOTSUP] = [5, 9, 11, 13, 17, 20, 21, 22, 36, 40, 95];
const LONGEST_NAME = 255;

const ACCESS = 3, WRITE_ONLY = 1, CREATE = 0x40, EXCLUSIVE = 0x80, TRUNCATE = 0x200, APPEND = 0x400, NONBLOCKING = 0x800, SYNCHRONOUS = 0x101000, DIRECTORY = 0x10000, NOT_FOLLOWING = 0x20000;
const ARM_DIRECTORY = 0x4000, ARM_NOT_FOLLOWING = 0x8000, ARM_CLOSE_ON_EXEC = 0x80000, ARM_LARGE = 0x20000, NO_TERMINAL = 0x100;
const PORTABLE = ACCESS | CREATE | EXCLUSIVE | TRUNCATE | APPEND | NONBLOCKING | SYNCHRONOUS;
const LINK_ITSELF = 0x100, REMOVE_DIRECTORY = 0x200;

const [encoder, decoder] = [new TextEncoder(), new TextDecoder()];

const fail = (errno) => {
  throw Object.assign(new Error(`errno ${errno}`), { errno });
};
const nanoseconds = (milliseconds) => {
  const seconds = Math.floor(milliseconds / 1000);
  return [BigInt(seconds), BigInt(Math.min(999999999, Math.round((milliseconds - seconds * 1000) * 1e6)))];
};
const joined = (base, path) => (path.startsWith('/') ? path : `${base === '/' ? '' : base}/${path}`);

class Request {
  #bytes;
  #view;
  #at = 0;

  constructor(bytes) {
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  }

  uint32() {
    this.#at += 4;
    return this.#view.getUint32(this.#at - 4, true);
  }

  uint64() {
    this.#at += 8;
    return this.#view.getBigInt64(this.#at - 8, true);
  }

  bytes(size = this.#bytes.length - this.#at) {
    this.#at += size;
    return this.#bytes.subarray(this.#at - size, this.#at);
  }

  text = (size) => decoder.decode(this.bytes(size).slice());

  string = () => this.text(this.uint32());
}

class Status {
  constructor({ device, fs }, path, { type, mode, size = 0, nlink, uid = USER, gid = USER, ino, atimeMs, mtimeMs, ctimeMs }) {
    this.device = BigInt(device);
    this.inode = inodeInMachine(path, ino ?? fs.stat(path)?.ino);
    this.mode = FORMATS[type] | (mode & 0o7777);
    this.links = nlink ?? (type === 'dir' ? 2 : 1);
    this.owner = [uid, gid];
    this.size = size;
    this.times = [atimeMs, mtimeMs, ctimeMs].map(nanoseconds);
  }

  forWasi() {
    const view = new DataView(new ArrayBuffer(60));
    const times = this.times.map(([seconds, fraction]) => seconds * 1000000000n + fraction);
    [this.device, this.inode, BigInt(this.links), BigInt(this.size), ...times].forEach((value, i) => view.setBigUint64(i * 8, value, true));
    view.setUint32(56, this.mode, true);
    return new Uint8Array(view.buffer);
  }

  forLinux() {
    const view = new DataView(new ArrayBuffer(128));
    view.setBigUint64(0, this.device, true);
    view.setBigUint64(8, this.inode, true);
    [this.mode, this.links, ...this.owner].forEach((value, i) => view.setUint32(16 + i * 4, value, true));
    view.setBigUint64(48, BigInt(this.size), true);
    view.setUint32(56, PAGE, true);
    view.setBigUint64(64, BigInt(Math.ceil(this.size / BLOCK)), true);
    this.times.flat().forEach((value, i) => view.setBigUint64(72 + i * 8, value, true));
    return new Uint8Array(view.buffer);
  }
}

class OpenFile {
  offset = 0;
  count = 1;

  constructor(project, path, flags, file) {
    Object.assign(this, { project, path, flags, file });
  }

  get isDirectory() {
    return !this.file;
  }

  get attributes() {
    return this.file ? this.file.getattr() : this.project.fs.getattr(this.path);
  }

  get isAtItsPath() {
    return this.project.fs.stat(this.path)?.ino === this.attributes.ino;
  }

  get mayChange() {
    return !this.isAtItsPath || this.project.seen.mayChange(this.path);
  }

  moved(from, to) {
    if (this.path === from || this.path.startsWith(`${from}/`)) this.path = to + this.path.slice(from.length);
  }

  read(size, offset) {
    if (this.isDirectory) fail(EISDIR);
    if ((this.flags & ACCESS) === WRITE_ONLY) fail(EBADF);
    return this.file.read(offset, size);
  }

  write(bytes, offset) {
    if (!(this.flags & ACCESS)) fail(EBADF);
    if (bytes.length) this.file.write(offset, bytes);
  }

  entries(isRestarted) {
    if (!this.isDirectory) fail(ENOTDIR);
    if (isRestarted || !this.listed) {
      const { fs } = this.project;
      const parent = this.path === '/' ? '/' : dirname(this.path);
      this.listed = [{ name: '.', type: 'dir', path: this.path }, { name: '..', type: 'dir', path: parent }, ...fs.readdir(this.path)];
    }
    return this.listed;
  }
}

class ProgramSession {
  #projects;
  #directory;
  #umask;
  #files = new Map();
  #moving = new Set();
  #given = new Set();

  constructor(projects, { cwd, umask }) {
    this.#projects = projects;
    this.#directory = cwd;
    this.#umask = umask;
  }

  answer(operation, payload, reply) {
    const respond = (errno, parts = []) => {
      const place = reply(4 + parts.reduce((size, { length }) => size + length, 0));
      new DataView(place.buffer, place.byteOffset).setInt32(0, errno, true);
      let at = 4;
      for (const part of parts) {
        place.set(part, at);
        at += part.length;
      }
      return true;
    };
    const { stackTraceLimit } = Error;
    Error.stackTraceLimit = 0;
    try {
      const request = new Request(payload);
      const bases = [request.string(), request.string()];
      const parts = this[operation]?.(request, bases);
      return parts ? respond(0, parts.map((part) => (part instanceof Uint8Array ? part : numbers(part)))) : false;
    } catch (error) {
      if (!error.errno) console.error(error);
      return respond(error.errno ?? EIO);
    } finally {
      Error.stackTraceLimit = stackTraceLimit;
    }
  }

  close() {
    this.#files.clear();
  }

  #open(fd) {
    return this.#files.get(fd)?.open;
  }

  #at(base, path, fd) {
    if (path.startsWith('/')) return path;
    const open = this.#open(fd);
    if (open) return joined(open.project.root + open.path, path);
    return joined(base === CURRENT_DIRECTORY ? this.#directory : base, path);
  }

  #find(address, isFollowed) {
    if (!address) return undefined;
    for (const project of this.#projects()) {
      const path = resolveInProject(project.fs, project.root, address, isFollowed);
      if (path) return { project, fs: project.fs, path, needsDirectory: address.endsWith('/') };
    }
    return undefined;
  }

  #status = ({ project, path }) => new Status(project, path, project.fs.getattr(path));

  #located(address, isFollowed) {
    const found = this.#find(address, isFollowed);
    if (found?.needsDirectory && found.fs.stat(found.path)?.type === 'file') fail(ENOTDIR);
    return found;
  }

  #changing(address, isFollowed) {
    const found = this.#located(address, isFollowed);
    if (!found || found.path === '/' || !found.project.seen.mayChange(found.path)) return undefined;
    return found;
  }

  #changingEntry(address) {
    const found = this.#changing(address, false);
    if (!found) return undefined;
    const name = basename(found.path);
    if (/(^|\/)\.{1,2}\/*$/.test(address)) return undefined;
    if (encoder.encode(name).length > LONGEST_NAME) fail(ENAMETOOLONG);
    const { type, mode } = found.fs.getattr(dirname(found.path));
    if (type !== 'dir') fail(ENOTDIR);
    if (!(mode & (WRITABLE << 6))) fail(EACCES);
    return found;
  }

  #free(least = FIRST) {
    const from = Math.max(least, FIRST);
    for (let fd = END - 1; fd >= from; fd--) if (![this.#files, this.#moving, this.#given].some((used) => used.has(fd))) return fd;
    return undefined;
  }

  #openAt(address, flags, mode, isCloseOnExec) {
    const isExclusive = Boolean(flags & CREATE && flags & EXCLUSIVE);
    const isFollowed = !(flags & NOT_FOLLOWING) && !isExclusive;
    const found = this.#located(address, isFollowed);
    const fd = this.#free();
    if (!found || !fd) return undefined;
    const { project, fs, path } = found;
    const attributes = fs.stat(path);
    const isWriting = Boolean(flags & ACCESS);
    let file;
    if (!attributes) {
      if (!(flags & CREATE)) fs.getattr(path);
      if (found.needsDirectory) fail(EISDIR);
      if (!this.#changingEntry(address)) return undefined;
      file = fs.create(path, mode & ~this.#umask & 0o7777);
    } else {
      if (isExclusive) fail(EEXIST);
      if (attributes.type === 'symlink') fail(ELOOP);
      if (attributes.type === 'dir' && (isWriting || flags & (CREATE | TRUNCATE))) fail(EISDIR);
      if (attributes.type !== 'dir' && flags & DIRECTORY) fail(ENOTDIR);
      const isChanging = attributes.type === 'file' && (isWriting || flags & TRUNCATE);
      if (isChanging && !project.seen.mayChange(path)) return undefined;
      const wanted = (isWriting ? WRITABLE : 0) | ((flags & ACCESS) === WRITE_ONLY ? 0 : READABLE);
      if (((attributes.mode >> 6) & wanted) !== wanted) fail(EACCES);
      if (attributes.type === 'file') file = fs.open(path, { read: true, write: isWriting, truncate: Boolean(flags & TRUNCATE), append: false });
    }
    this.#files.set(fd, { open: new OpenFile(project, path, flags & (ACCESS | APPEND | NONBLOCKING | SYNCHRONOUS | DIRECTORY), file), isCloseOnExec });
    return fd;
  }

  #access(address, wanted) {
    const found = this.#located(address, true);
    if (!found) return undefined;
    const { type, mode } = found.fs.getattr(found.path);
    if (((mode >> 6) & wanted & (type === 'dir' ? READABLE | WRITABLE | EXECUTABLE : wanted)) !== wanted) fail(EACCES);
    return [];
  }

  #setAttributes(address, isFollowed, attributes) {
    const found = this.#changing(address, isFollowed);
    if (!found || (!isFollowed && found.fs.stat(found.path)?.type === 'symlink')) return undefined;
    found.fs.setattr(found.path, attributes);
    return [];
  }

  #setFileAttributes({ project, path, file }, attributes) {
    if (file) file.setattr(attributes);
    else project.fs.setattr(path, attributes);
    return [];
  }

  #makeDirectory(address, mode) {
    const found = this.#located(address, false);
    if (found && basename(found.path) === EMPTYING) return found.project.seen.empty(dirname(found.path));
    if (found && found.fs.stat(found.path)) fail(EEXIST);
    const place = this.#changingEntry(address);
    if (!place) return undefined;
    place.fs.mkdir(place.path, mode & ~this.#umask & 0o7777);
    return [];
  }

  #owns = (...owner) => owner.every((id) => id === USER || id === 0xffffffff);

  #statistics({ fs }) {
    const { bsize = PAGE, blocks = 0, bfree = 0, bavail = bfree, files = 0, ffree = 0, namelen = LONGEST_NAME } = fs.statfs();
    const view = new DataView(new ArrayBuffer(120));
    [FILE_SYSTEM, bsize, blocks, bfree, bavail, files, ffree, 0, namelen, bsize].forEach((value, i) => view.setBigUint64(i * 8, BigInt(value), true));
    return new Uint8Array(view.buffer);
  }

  [16](request) {
    const open = this.#open(request.uint32());
    if (!open) return undefined;
    const bytes = open.read(request.uint32(), open.offset);
    open.offset += bytes.length;
    return [bytes];
  }

  [17](request) {
    const open = this.#open(request.uint32());
    const size = request.uint32();
    return open && [open.read(size, Number(request.uint64()))];
  }

  [18](request) {
    const open = this.#open(request.uint32());
    if (!open?.mayChange) return undefined;
    const bytes = request.bytes();
    if (open.flags & APPEND && open.file) open.offset = open.attributes.size;
    open.write(bytes, open.offset);
    open.offset += bytes.length;
    return [[bytes.length]];
  }

  [19](request) {
    const open = this.#open(request.uint32());
    const offset = Number(request.uint64());
    if (!open?.mayChange) return undefined;
    const bytes = request.bytes();
    open.write(bytes, open.flags & APPEND ? open.attributes.size : offset);
    return [[bytes.length]];
  }

  [20](request) {
    const open = this.#open(request.uint32());
    if (!open) return undefined;
    const from = [() => 0, () => open.offset, () => open.attributes.size][request.uint32()];
    const offset = from() + Number(request.uint64());
    if (offset < 0) fail(EINVAL);
    open.offset = offset;
    return [[BigInt(offset)]];
  }

  [21](request) {
    const fd = request.uint32();
    const { open } = this.#files.get(fd) ?? {};
    this.#files.delete(fd);
    return open && [];
  }

  [22](request) {
    const open = this.#open(request.uint32());
    return open && [new Status(open.project, open.path, open.attributes).forWasi()];
  }

  [23](request) {
    const open = this.#open(request.uint32());
    return open && [[FORMATS[open.isDirectory ? 'dir' : 'file'], open.flags, 0, 0]];
  }

  [24](request) {
    const open = this.#open(request.uint32());
    if (!open) return undefined;
    const flags = request.uint32();
    if ((flags ^ open.flags) & SYNCHRONOUS) fail(ENOTSUP);
    open.flags = (open.flags & ~(APPEND | NONBLOCKING)) | (flags & (APPEND | NONBLOCKING));
    return [];
  }

  [25](request, [base]) {
    const fd = request.uint32();
    const flags = request.uint32();
    const opened = this.#openAt(this.#at(base, request.text(), fd), flags, 0o666, true);
    return opened && [[opened]];
  }

  [26](request, [base]) {
    const fd = request.uint32();
    const isFollowed = !(request.uint32() & LINK_ITSELF);
    const found = this.#located(this.#at(base, request.text(), fd), isFollowed);
    return found && [this.#status(found).forWasi()];
  }

  [27](request) {
    const open = this.#open(request.uint32());
    if (!open) return undefined;
    const room = request.uint32();
    const start = Number(request.uint64());
    const { fs } = open.project;
    const entries = open.entries(start === 0);
    const parts = [];
    let size = 0;
    for (let i = start; i < entries.length && size < room; i++) {
      const { name, type, ino, path = joined(open.path, name) } = entries[i];
      const text = encoder.encode(name);
      const header = new DataView(new ArrayBuffer(24));
      header.setBigUint64(0, BigInt(i + 1), true);
      header.setBigUint64(8, inodeInMachine(path, ino ?? fs.stat(path)?.ino), true);
      header.setUint32(16, text.length, true);
      header.setUint8(20, WASI_TYPES[type]);
      for (const part of [new Uint8Array(header.buffer), text]) {
        parts.push(part.subarray(0, room - size));
        size += parts.at(-1).length;
      }
    }
    return parts;
  }

  [28](request, [base]) {
    const fd = request.uint32();
    return this.#makeDirectory(this.#at(base, request.text(), fd), 0o777);
  }

  [29](request, [base]) {
    const fd = request.uint32();
    const isDirectory = Boolean(request.uint32() & REMOVE_DIRECTORY);
    const found = this.#changingEntry(this.#at(base, request.text(), fd));
    if (!found) return undefined;
    if (!isDirectory && found.fs.stat(found.path)?.type === 'dir') fail(EISDIR);
    found.fs.remove(found.path, isDirectory);
    return [];
  }

  [30](request, bases) {
    const directories = [request.uint32(), request.uint32()];
    const [from, to] = bases.map((base, i) => this.#changingEntry(this.#at(base, request.string(), directories[i])));
    if (!from || !to || from.project !== to.project) return undefined;
    const { fs, project, path } = from;
    if (fs.getattr(path).type === 'dir' && project.seen.hasLookedInto(path)) return undefined;
    fs.rename(path, to.path);
    for (const { open } of this.#files.values()) if (open.project === project) open.moved(path, to.path);
    return [];
  }

  [31](request, [base]) {
    const fd = request.uint32();
    const found = this.#located(this.#at(base, request.text(), fd), false);
    if (!found) return undefined;
    if (found.fs.getattr(found.path).type !== 'symlink') fail(EINVAL);
    return [encoder.encode(found.fs.readlink(found.path))];
  }

  [32](request, [base]) {
    const fd = request.uint32();
    const target = request.string();
    const found = this.#changingEntry(this.#at(base, request.string(), fd));
    if (!found) return undefined;
    if (found.fs.stat(found.path)) fail(EEXIST);
    found.fs.symlink(found.path, target);
    return [];
  }

  [33](request) {
    const open = this.#open(request.uint32());
    if (!open?.mayChange) return undefined;
    if (!open.file || !(open.flags & ACCESS)) fail(EINVAL);
    return this.#setFileAttributes(open, { size: Number(request.uint64()) });
  }

  [34](request) {
    return this.#open(request.uint32()) && [];
  }

  [35](request, [base]) {
    const fd = request.uint32();
    const isFollowed = !(request.uint32() & LINK_ITSELF);
    const times = {};
    for (const name of ['atimeMs', 'mtimeMs']) {
      const time = request.uint64();
      if (time !== UNCHANGED) times[name] = time === NOW ? Date.now() : Number(time) / 1e6;
    }
    const path = request.text();
    if (path) return this.#setAttributes(this.#at(base, path, fd), isFollowed, times);
    const open = this.#open(fd);
    return open?.mayChange ? this.#setFileAttributes(open, times) : undefined;
  }

  [36](request, bases) {
    const directories = [request.uint32(), request.uint32()];
    if (request.uint32()) return undefined;
    const [target, link] = bases.map((base, i) => this.#at(base, request.string(), directories[i]));
    const [from, to] = [this.#located(target, false), this.#changingEntry(link)];
    if (!from || !to || from.project !== to.project || from.fs.getattr(from.path).type !== 'file') return undefined;
    from.fs.link(from.path, to.path);
    return [];
  }

  [44](request) {
    const open = this.#open(request.uint32());
    if (!open?.mayChange) return undefined;
    if (!open.file || !(open.flags & ACCESS)) fail(EBADF);
    const size = Number(request.uint64()) + Number(request.uint64());
    return size > open.attributes.size ? this.#setFileAttributes(open, { size }) : [];
  }

  [45](request, [base]) {
    const number = request.uint32();
    const parameters = Array.from({ length: request.uint32() }, () => ({ kind: request.uint32(), size: request.uint32(), value: request.uint64() }));
    const values = parameters.map(({ kind, size, value }) => {
      if (kind === 0) return Number(BigInt.asUintN(32, value));
      return kind & 1 ? request.bytes(size).slice() : size;
    });
    const path = (i) => decoder.decode(values[i].subarray(0, -1));
    const answer = this[`call${number}`]?.(values, (i) => this.#at(base, path(i), i ? values[0] : 0xffffffff));
    if (!answer) return undefined;
    const [result, ...outputs] = answer;
    return [[BigInt(result)], ...outputs.flatMap((bytes) => [[bytes.length], bytes])];
  }

  call23([fd]) {
    const { open } = this.#files.get(fd) ?? {};
    const copy = this.#free();
    if (!open || !copy) return undefined;
    this.#files.set(copy, { open, isCloseOnExec: false });
    return [copy];
  }

  call25([fd, command, argument]) {
    const entry = this.#files.get(fd);
    if (!entry) return undefined;
    const { open } = entry;
    switch (command) {
      case 0:
      case 1030: {
        const copy = this.#free(argument);
        if (copy) this.#files.set(copy, { open, isCloseOnExec: command === 1030 });
        return copy && [copy];
      }
      case 1: return [entry.isCloseOnExec ? 1 : 0];
      case 2:
        entry.isCloseOnExec = Boolean(argument & 1);
        return [0];
      case 3: return [(open.flags & PORTABLE) | (open.isDirectory ? ARM_DIRECTORY : 0) | ARM_LARGE];
      case 4:
        open.flags = (open.flags & ~(APPEND | NONBLOCKING)) | (argument & (APPEND | NONBLOCKING));
        return [0];
      default: return undefined;
    }
  }

  call34([, , mode], at) {
    return this.#makeDirectory(at(1), mode) && [0];
  }

  call43(values, at) {
    const found = this.#located(at(0), true);
    if (!found) return undefined;
    found.fs.getattr(found.path);
    return [0, this.#statistics(found)];
  }

  call44([fd]) {
    const open = this.#open(fd);
    return open && [0, this.#statistics(open.project)];
  }

  call48([, , wanted], at) {
    return this.#access(at(1), wanted) && [0];
  }

  call52([fd, mode]) {
    const open = this.#open(fd);
    return open?.mayChange ? this.#setFileAttributes(open, { mode: mode & 0o7777 }) && [0] : undefined;
  }

  call53([, , mode], at) {
    return this.#setAttributes(at(1), true, { mode: mode & 0o7777 }) && [0];
  }

  call54([, , user, group, flags], at) {
    const found = this.#owns(user, group) && this.#located(at(1), !(flags & LINK_ITSELF));
    return found ? found.fs.getattr(found.path) && [0] : undefined;
  }

  call55([fd, user, group]) {
    return this.#open(fd) && this.#owns(user, group) ? [0] : undefined;
  }

  call56([, , flags, mode], at) {
    const portable = (flags & PORTABLE) | (flags & ARM_DIRECTORY ? DIRECTORY : 0) | (flags & ARM_NOT_FOLLOWING ? NOT_FOLLOWING : 0);
    if (flags & ~(PORTABLE | ARM_DIRECTORY | ARM_NOT_FOLLOWING | ARM_CLOSE_ON_EXEC | ARM_LARGE | NO_TERMINAL)) return undefined;
    const fd = this.#openAt(at(1), portable, mode, Boolean(flags & ARM_CLOSE_ON_EXEC));
    return fd && [fd];
  }

  call57([fd]) {
    const isOpen = this.#files.delete(fd);
    return isOpen ? [0] : undefined;
  }

  call79([, , , flags], at) {
    if (flags & ~LINK_ITSELF) return undefined;
    const found = this.#located(at(1), !(flags & LINK_ITSELF));
    return found && [0, this.#status(found).forLinux()];
  }

  call80([fd]) {
    const open = this.#open(fd);
    return open && [0, new Status(open.project, open.path, open.attributes).forLinux()];
  }

  #unsupported = ([fd]) => (this.#open(fd) ? fail(ENOTSUP) : undefined);
  call7 = this.#unsupported;
  call10 = this.#unsupported;
  call13 = this.#unsupported;
  call16 = this.#unsupported;

  [512](request) {
    const fd = request.uint32();
    if (this.#moving.has(fd)) fail(EAGAIN);
    const { open, isCloseOnExec } = this.#files.get(fd) ?? {};
    if (!open?.isAtItsPath) return undefined;
    this.#files.delete(fd);
    this.#moving.add(fd);
    const flags = (open.flags & PORTABLE) | (open.isDirectory ? ARM_DIRECTORY : 0);
    return [[flags, isCloseOnExec ? ARM_CLOSE_ON_EXEC : 0, BigInt(open.offset)], encoder.encode(`${open.project.root}${open.path}\0`)];
  }

  [513](request, [base]) {
    this.#directory = this.#at(base, request.text());
    return [];
  }

  [514](request) {
    this.#umask = request.uint32();
    return [];
  }

  [515](request, [base]) {
    const found = this.#find(this.#at(base, request.text().replace(/\0$/, '')), true);
    found?.project.seen.watch(found.path);
    return [];
  }

  [516](request) {
    const fd = request.uint32();
    const isOpen = Boolean(request.uint32());
    this.#files.delete(fd);
    this.#moving.delete(fd);
    if (isOpen) this.#given.add(fd);
    else this.#given.delete(fd);
    return [];
  }
}

function numbers(values) {
  const view = new DataView(new ArrayBuffer(values.reduce((size, value) => size + (typeof value === 'bigint' ? 8 : 4), 0)));
  let at = 0;
  for (const value of values) {
    if (typeof value === 'bigint') view.setBigInt64(at, value, true);
    else view.setUint32(at, value, true);
    at += typeof value === 'bigint' ? 8 : 4;
  }
  return new Uint8Array(view.buffer);
}

export class ProgramFiles {
  #projects;

  constructor(projects) {
    this.#projects = projects;
  }

  #ready = () => [...this.#projects].filter(({ device }) => device);

  roots = () => this.#ready().map(({ root }) => root);

  open = ({ cwd, umask, uid }) => {
    return uid === USER ? new ProgramSession(this.#ready, { cwd, umask }) : { answer: () => false, close() {} };
  };
}
