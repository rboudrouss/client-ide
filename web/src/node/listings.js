import { basename, dirname, join } from '@jspm/core/nodelibs/path';

const LINK = 'symlink';
const nextTask = setTimeout.bind(globalThis);
const READING = new Set(['stat', 'lstat', 'readdir', 'read', 'readlink', 'realpath', 'access', 'fetch', 'watch', 'unwatch', 'settled', 'databaseOpen', 'databaseSnapshot', 'databaseCommit', 'databaseClose']);

export class Listings {
  #bridge;
  #entries = new Map();
  #real = new Map([['/', '/']]);

  constructor(bridge) {
    this.#bridge = bridge;
    bridge.onCall = (method) => READING.has(method) || this.#clear();
  }

  #clear() {
    this.#entries.clear();
    this.#real = new Map([['/', '/']]);
  }

  #ask(method, path) {
    try {
      return this.#bridge.callSync(method, [path]);
    } catch {
      return undefined;
    }
  }

  #list(directory) {
    if (!this.#entries.has(directory)) {
      if (!this.#entries.size) nextTask(() => this.#clear());
      const isDirectory = this.kind(directory) === 'directory';
      const entries = isDirectory ? this.#ask('readdir', directory) : [];
      this.#entries.set(directory, entries && new Map(entries.map(({ name, type }) => [name, type])));
    }
    return this.#entries.get(directory);
  }

  #typeOf(path) {
    const entries = this.#list(dirname(path));
    return entries ? entries.get(basename(path)) : LINK;
  }

  kind(path) {
    if (path === '/') return 'directory';
    const listed = this.#typeOf(path);
    const type = listed === LINK ? this.#ask('stat', path)?.type : listed;
    return type && (type === 'dir' ? 'directory' : 'file');
  }

  realpath(path) {
    if (!this.#real.has(path)) {
      this.#real.set(path, this.#typeOf(path) === LINK ? this.#ask('realpath', path) : join(this.realpath(dirname(path)), basename(path)));
    }
    return this.#real.get(path);
  }
}
