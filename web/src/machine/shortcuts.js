import { basename, dirname } from '@jspm/core/nodelibs/path';
import { SystemError } from '../machine-files.js';

const FORMATS = { file: 0o100000, dir: 0o040000, symlink: 0o120000 };
const USER = 1000;
const UMASK = 0o022;
const EXECUTE = 1;
const MOST_LINKS = 40;
const FOLLOWING = new Set(['stat', 'realpath', 'access', 'readdir', 'read']);
const NOT_FOLLOWING = new Set(['lstat', 'readlink']);
const CHANGING_TARGET = new Set(['chmod', 'utimes', 'truncate', 'write']);
const CHANGING_ENTRY = new Set(['mkdir', 'unlink', 'rmdir']);

class ProjectOperations {
  #fs;
  #root;

  constructor(fs, root) {
    this.#fs = fs;
    this.#root = root;
  }

  #status(path) {
    const { type, mode, nlink, ino, size, atimeMs, mtimeMs, ctimeMs } = this.#fs.getattr(path);
    return { type, mode: FORMATS[type] | mode, uid: USER, gid: USER, nlink, ino, size, atimeMs: Math.floor(atimeMs), mtimeMs: Math.floor(mtimeMs), ctimeMs: Math.floor(ctimeMs) };
  }

  #fail(code) {
    throw Object.assign(new Error(code), { code });
  }

  stat = (path) => this.#status(path);
  lstat = (path) => this.#status(path);
  readlink = (path) => this.#fs.readlink(path);
  unlink = (path) => this.#fs.remove(path, false);
  rmdir = (path) => this.#fs.remove(path, true);
  mkdir = (path, mode = 0o777) => this.#fs.mkdir(path, mode & ~UMASK);
  chmod = (path, mode) => this.#fs.setattr(path, { mode: mode & 0o7777 });
  truncate = (path, size = 0) => this.#fs.setattr(path, { size });
  utimes = (path, atimeMs, mtimeMs) => this.#fs.setattr(path, { atimeMs, mtimeMs });
  symlink = (path, target) => this.#fs.symlink(path, target);
  rename = (from, to) => this.#fs.rename(from, to);
  readdir = (path) => this.#fs.readdir(path).map(({ name, type }) => ({ name, type }));

  realpath(path) {
    this.#fs.getattr(path);
    return path === '/' ? this.#root : this.#root + path;
  }

  access(path, wanted = 0) {
    const { type, mode } = this.#fs.getattr(path);
    if (wanted & EXECUTE && type === 'file' && !(mode & 0o111)) this.#fail('EACCES');
  }

  read(path, offset = 0, size = Infinity) {
    const file = this.#fs.open(path, { read: true });
    return file.read(offset, Math.min(size, file.getattr().size)).slice();
  }

  write(path, data, { create = true, exclusive = false, truncate = true, append = false, mode = 0o666, offset = 0 } = {}) {
    const existing = this.#fs.stat(path);
    if (!existing && !create) this.#fail('ENOENT');
    if (existing && exclusive) this.#fail('EEXIST');
    const file = existing ? this.#fs.open(path, { write: true, truncate }) : this.#fs.create(path, mode & ~UMASK);
    if (data.length) file.write(append ? file.getattr().size : offset, data);
  }
}

export class ProjectShortcuts {
  #fs;
  #root;
  #seen;
  #operations;

  constructor(fs, root, seen) {
    this.#fs = fs;
    this.#root = root;
    this.#seen = seen;
    this.#operations = new ProjectOperations(fs, root);
  }

  #within(path) {
    if (path === this.#root) return '';
    return path.startsWith(`${this.#root}/`) ? path.slice(this.#root.length) : undefined;
  }

  #resolve(path, isFollowed) {
    const inside = this.#within(path);
    if (inside === undefined) return undefined;
    let names = inside.split('/');
    let current = '';
    let links = 0;
    while (names.length) {
      const name = names.shift();
      if (!name || name === '.') continue;
      if (name === '..') {
        if (!current) return undefined;
        current = current.slice(0, current.lastIndexOf('/'));
        continue;
      }
      const next = `${current}/${name}`;
      const isLink = (isFollowed || names.length) && this.#fs.stat(next)?.type === 'symlink';
      if (!isLink) {
        current = next;
        continue;
      }
      if (++links > MOST_LINKS) return undefined;
      const target = this.#fs.readlink(next);
      const targetInside = target.startsWith('/') ? this.#within(target) : undefined;
      if (target.startsWith('/') && targetInside === undefined) return undefined;
      if (targetInside !== undefined) current = '';
      names = [...(targetInside ?? target).split('/'), ...names];
    }
    return current || '/';
  }

  #isUnseen = (path) => path !== '/' && !this.#seen.hasLookedFor(path);

  #locate(operation, [path, other]) {
    if (FOLLOWING.has(operation) || NOT_FOLLOWING.has(operation)) return [this.#resolve(path, FOLLOWING.has(operation))];
    if (operation === 'rename') {
      const [from, to] = [this.#resolve(path), this.#resolve(other)];
      const isUnseen = from && to && this.#isUnseen(from) && this.#isUnseen(to) && !this.#seen.hasLookedInto(from);
      return [isUnseen ? from : undefined, to];
    }
    if (operation === 'symlink') {
      const link = this.#resolve(other);
      return [link && this.#isUnseen(link) ? link : undefined, path];
    }
    if (!CHANGING_TARGET.has(operation) && !CHANGING_ENTRY.has(operation)) return [];
    const target = this.#resolve(path, CHANGING_TARGET.has(operation));
    return [target && this.#isUnseen(target) ? target : undefined];
  }

  find(operation, args) {
    const [target, other] = this.#locate(operation, args);
    if (!target) return undefined;
    const rest = other === undefined ? args.slice(1) : [other];
    return () => {
      try {
        return this.#operations[operation](target, ...rest);
      } catch (error) {
        throw error.code ? new SystemError(error.code, operation, args[0]) : error;
      }
    };
  }

  watch(path, listener) {
    const watched = this.#resolve(path, true);
    if (!watched || !this.#fs.exists(watched)) return undefined;
    const report = (type, changed) => {
      if (changed === watched) listener({ type, name: this.#fs.stat(watched)?.type === 'dir' ? '' : basename(watched) });
      else if (dirname(changed) === watched) listener({ type, name: basename(changed) });
    };
    return this.#fs.onChange(({ type, path: changed, to }) => {
      if (type === 'rename') {
        report('deleted', changed);
        report('created', to);
      } else report({ create: 'created', mkdir: 'created', symlink: 'created', remove: 'deleted' }[type] ?? 'changed', changed);
    });
  }
}

const OPERATIONS = [...FOLLOWING, ...NOT_FOLLOWING, ...CHANGING_TARGET, ...CHANGING_ENTRY, 'rename', 'symlink'];

const first = (items, find) => {
  for (const item of items) {
    const found = find(item);
    if (found) return found;
  }
  return undefined;
};

export function withShortcuts(machine, projects) {
  const operation = (name) => async (...args) => {
    const direct = first(projects, ({ shortcuts }) => shortcuts.find(name, args));
    return direct ? direct() : machine[name](...args);
  };
  return {
    pid: machine.pid,
    watch: async (path, listener) => first(projects, ({ shortcuts }) => shortcuts.watch(path, listener)) ?? machine.watch(path, listener),
    ...Object.fromEntries(OPERATIONS.map((name) => [name, operation(name)])),
  };
}
