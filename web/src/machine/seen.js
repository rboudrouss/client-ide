import { basename, dirname, join } from '@jspm/core/nodelibs/path';

const CHILD_LOOKUPS = ['open', 'create', 'mkdir', 'symlink', 'readlink', 'remove', 'setattr'];
const MISSING_NAME_CACHED = 2000;
const EMPTYING = '.client-ide-empty';
const EMPTIED = { code: 'ENODATA', errno: 61 };

export class SeenByMachine {
  #fs;
  #directories = new Set();
  #missing = new Map();

  constructor(fs) {
    this.#fs = fs;
    for (const method of CHILD_LOOKUPS) {
      this[method] = (path, ...args) => {
        this.#remember(dirname(path));
        return fs[method](path, ...args);
      };
    }
    this.statfs = () => fs.statfs();
    const { mkdir } = this;
    this.mkdir = (path, ...args) => (basename(path) === EMPTYING ? this.#empty(dirname(path)) : mkdir(path, ...args));
  }

  #empty(directory) {
    for (const name of this.#fs.list(directory)) this.#fs.rm(join(directory, name), { recursive: true });
    throw Object.assign(new Error('The directory is empty now'), EMPTIED);
  }

  #remember(directory) {
    const { ino } = this.#fs.stat(directory) ?? {};
    if (ino) this.#directories.add(ino);
  }

  #rememberMissing(path) {
    const now = Date.now();
    for (const [other, time] of this.#missing) {
      if (now - time < MISSING_NAME_CACHED) break;
      this.#missing.delete(other);
    }
    this.#missing.delete(path);
    this.#missing.set(path, now);
  }

  getattr(path) {
    if (this.#fs.exists(path)) this.#remember(dirname(path));
    else this.#rememberMissing(path);
    return this.#fs.getattr(path);
  }

  readdir(path) {
    this.#remember(path);
    return this.#fs.readdir(path);
  }

  rename(from, to) {
    this.#remember(dirname(from));
    this.#remember(dirname(to));
    return this.#fs.rename(from, to);
  }

  hasLookedInto = (directory) => this.#directories.has(this.#fs.stat(directory)?.ino);

  hasLookedFor = (path) => this.hasLookedInto(dirname(path)) || Date.now() - (this.#missing.get(path) ?? 0) < MISSING_NAME_CACHED;
}
