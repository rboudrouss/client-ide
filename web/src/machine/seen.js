import { basename, dirname, join } from '@jspm/core/nodelibs/path';

const LOOKING = ['open', 'create', 'mkdir', 'symlink', 'readlink', 'remove', 'setattr', 'getattr', 'readdir'];
const REMEMBERED = 1500;
const WATCHERS_KEPT = 1000;
const EMPTIED = { code: 'ENODATA', errno: 61 };

export const EMPTYING = '.client-ide-empty';

export class SeenByMachine {
  #fs;
  #findWatched;
  #onEmptied;
  #recent = new Map();
  #directories = new Set();
  #watched = new Set();
  #watchersAsOf = -Infinity;
  #isLookingForWatchers = false;

  constructor(fs, { findWatched = async () => [], onEmptied = () => {} } = {}) {
    this.#fs = fs;
    this.#findWatched = findWatched;
    this.#onEmptied = onEmptied;
    for (const method of LOOKING) {
      this[method] = (path, ...args) => {
        this.#remember(path);
        return fs[method](path, ...args);
      };
    }
    this.statfs = () => fs.statfs();
    const { mkdir } = this;
    this.mkdir = (path, ...args) => (basename(path) === EMPTYING ? this.empty(dirname(path)) : mkdir(path, ...args));
  }

  rename(from, to) {
    this.#remember(from);
    this.#remember(to);
    return this.#fs.rename(from, to);
  }

  link(target, path) {
    this.#remember(target);
    this.#remember(path);
    return this.#fs.link(target, path);
  }

  empty(directory) {
    for (const name of this.#fs.list(directory)) this.#fs.rm(join(directory, name), { recursive: true });
    this.#onEmptied(directory);
    throw Object.assign(new Error('The directory is empty now'), EMPTIED);
  }

  #remember(path) {
    const now = Date.now();
    for (const [other, time] of this.#recent) {
      if (now - time < REMEMBERED) break;
      this.#recent.delete(other);
    }
    this.#recent.delete(path);
    this.#recent.set(path, now);
    const { ino, type } = this.#fs.stat(path) ?? {};
    if (type === 'dir') this.#directories.add(ino);
  }

  watch(path) {
    const { ino } = this.#fs.stat(path) ?? {};
    if (ino) this.#watched.add(ino);
  }

  async #lookForWatchers() {
    if (this.#isLookingForWatchers) return;
    this.#isLookingForWatchers = true;
    const start = performance.now();
    try {
      this.#watched = new Set(await this.#findWatched());
      this.#watchersAsOf = start;
    } finally {
      this.#isLookingForWatchers = false;
    }
  }

  #isWatched(path) {
    const age = performance.now() - this.#watchersAsOf;
    if (age > WATCHERS_KEPT / 2) this.#lookForWatchers().catch(console.warn);
    if (age > WATCHERS_KEPT) return true;
    return [path, dirname(path)].some((place) => this.#watched.has(this.#fs.stat(place)?.ino));
  }

  hasLookedInto = (directory) => this.#directories.has(this.#fs.stat(directory)?.ino);

  mayChange = (path) => !(Date.now() - (this.#recent.get(path) ?? 0) < REMEMBERED) && !this.#isWatched(path);
}
