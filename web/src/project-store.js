import { MemoryFs } from 'unkernel-source/core/memfs.ts';
import { JOURNAL, openProjectDatabase, settled, STORE } from './storage.js';

const SAVE_DELAY = 300;
const COMPACTION_DELAY = 5000;
const REBUILT = /\/_build(\/|$)/;
const LARGE = 1 << 20;
const LARGEST_RECORD = 1 << 24;
const MOST_RECORDS = 500;
const SPARE = 1 << 25;
const BYTES_PER_ENTRY = 100;
const [REMOVED, SEPARATE] = ['removed', 'separate'];
const NOTHING = new Uint8Array();

const below = (path) => IDBKeyRange.bound(`${path}/`, `${path}0`, false, true);
const sizeOf = ({ entries, content }) => entries.length * BYTES_PER_ENTRY + content.length;
const sum = (sizes) => sizes.reduce((total, size) => total + size, 0);

class Journal {
  #store;
  #entries = [];
  #contents = [];
  #size = 0;
  #written = [];

  constructor(store) {
    this.#store = store;
  }

  finish() {
    this.#pack();
    return this.#written;
  }

  add(entry, content = NOTHING) {
    if (this.#size + content.length > LARGEST_RECORD) this.#pack();
    this.#entries.push(entry);
    this.#contents.push(content);
    this.#size += content.length;
  }

  #pack() {
    if (!this.#entries.length) return;
    const content = new Uint8Array(this.#size);
    let end = 0;
    for (const part of this.#contents) {
      content.set(part, end);
      end += part.length;
    }
    const record = { entries: this.#entries, content };
    this.#store.add(record);
    this.#written.push(sizeOf(record));
    this.#entries = [];
    this.#contents = [];
    this.#size = 0;
  }
}

class Restored {
  #fs;
  #times = [];

  constructor(fs) {
    this.#fs = fs;
  }

  put(path, { type, mode, mtimeMs, content, target }) {
    const known = this.#fs.stat(path)?.type;
    if (known && (known === 'dir') !== (type === 'dir')) this.remove(path);
    if (type === 'dir') this.#fs.mkdirp(path);
    else if (type === 'symlink') this.#fs.writeLink(path, target);
    else this.#fs.writeFile(path, content);
    if (type === 'dir') this.#times.push([path, { mode, mtimeMs }]);
    else if (type === 'file') this.#fs.setattr(path, { mode, mtimeMs });
  }

  remove(path) {
    this.#fs.rm(path, { recursive: true, force: true });
  }

  finish() {
    for (const [path, attributes] of this.#times) if (this.#fs.stat(path)?.type === 'dir') this.#fs.setattr(path, attributes);
  }
}

function restore(fs, separate, records) {
  const restored = new Restored(fs);
  for (const [path, entry] of separate) restored.put(path, entry);
  for (const { entries, content } of records) {
    let start = 0;
    for (const [path, type, mode, mtimeMs, detail] of entries) {
      if (type === REMOVED) restored.remove(path);
      else if (type === SEPARATE) restored.put(path, { type: 'file', content: separate.get(path)?.content ?? NOTHING, mode, mtimeMs });
      else if (type === 'symlink') restored.put(path, { type, target: detail });
      else {
        restored.put(path, { type, mode, mtimeMs, content: content.subarray(start, start + detail) });
        if (type === 'file') start += detail;
      }
    }
  }
  restored.finish();
}

class StoredProject {
  #name;
  #database;
  #changed = new Map();
  #linked = new Set();
  #separate;
  #sizes;
  #needed;
  #timer;
  #compaction;
  #lastSave = 0;
  onFailure;

  constructor(name) {
    this.#name = name;
  }

  async #open() {
    this.#database = await openProjectDatabase(this.#name);
    this.#database.onversionchange = () => {
      this.#database.close();
      this.#database = undefined;
    };
  }

  async load(initialFiles) {
    await this.#open();
    const transaction = this.#database.transaction([STORE, JOURNAL]);
    const store = transaction.objectStore(STORE);
    const [paths, contents, records] = await Promise.all([settled(store.getAllKeys()), settled(store.getAll()), settled(transaction.objectStore(JOURNAL).getAll())]);
    this.isNew = !paths.length && !records.length;
    this.fs = new MemoryFs(this.isNew ? initialFiles : undefined);
    restore(this.fs, new Map(paths.map((path, i) => [path, contents[i]])), records);
    this.#separate = new Set(paths);
    this.#sizes = records.map(sizeOf);
    this.#needed = this.#measure('/');
    if (this.isNew) for (const name of this.fs.list('/')) this.markChanged(`/${name}`, true);
    else if (this.#isSparse || (paths.length && !records.length)) this.#compaction = setTimeout(() => this.#compact().catch(() => {}), COMPACTION_DELAY);
    return this;
  }

  #measure(directory) {
    let needed = 0;
    for (const { name, type } of this.fs.readdir(directory)) {
      const path = `${directory === '/' ? '' : directory}/${name}`;
      if (REBUILT.test(path)) continue;
      const size = type === 'file' ? this.fs.getattr(path).size : 0;
      needed += BYTES_PER_ENTRY + (size < LARGE ? size : 0) + (type === 'dir' ? this.#measure(path) : 0);
    }
    return needed;
  }

  get #isSparse() {
    if (this.#sizes.length > MOST_RECORDS) return true;
    const written = sum(this.#sizes);
    if (written > 2 * this.#needed + SPARE) this.#needed = this.#measure('/');
    return written > 2 * this.#needed + SPARE;
  }

  #forget(store, path) {
    if (this.#separate.delete(path)) store.delete(path);
    if (!this.#separate.size) return;
    store.delete(below(path));
    for (const each of this.#separate) if (each.startsWith(`${path}/`)) this.#separate.delete(each);
  }

  #addAll(store, journal, directory) {
    for (const name of this.fs.list(directory)) {
      const path = `${directory === '/' ? '' : directory}/${name}`;
      if (!REBUILT.test(path)) this.#add(store, journal, path, true);
    }
  }

  #add(store, journal, path, isWhole) {
    const { type, mode, mtimeMs, size } = this.fs.stat(path);
    if (type === 'symlink') journal.add([path, type, mode, mtimeMs, this.fs.readlink(path)]);
    else if (type === 'dir') {
      journal.add([path, type, mode, mtimeMs]);
      if (isWhole) this.#addAll(store, journal, path);
    } else {
      const content = this.fs.open(path, {}).read(0, size);
      if (size < LARGE) return journal.add([path, type, mode, mtimeMs, size], content);
      this.#separate.add(path);
      store.put({ type, content }, path);
      journal.add([path, SEPARATE, mode, mtimeMs]);
    }
    return undefined;
  }

  async #write(save) {
    if (!this.#database) await this.#open();
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#lastSave = Date.now();
    const transaction = this.#database.transaction([STORE, JOURNAL], 'readwrite');
    const journal = new Journal(transaction.objectStore(JOURNAL));
    const [saved, sizes, separate] = [[...this.#changed], [...this.#sizes], new Set(this.#separate)];
    const linked = this.#linked;
    save(transaction, journal, saved);
    this.#sizes.push(...journal.finish());
    this.#changed.clear();
    this.#linked = new Set();
    return new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => {
        for (const [path, isWhole] of saved) this.#changed.set(path, isWhole || this.#changed.get(path));
        linked.forEach((inode) => this.#linked.add(inode));
        this.#sizes = sizes;
        this.#separate = separate;
        reject(transaction.error);
      };
    });
  }

  #findLinked(changed) {
    const linked = [];
    const search = (directory) => {
      for (const { name, type, ino } of this.fs.readdir(directory || '/')) {
        const path = `${directory}/${name}`;
        if (type === 'dir') search(path);
        else if (this.#linked.has(ino) && !changed.has(path) && !REBUILT.test(path)) linked.push([path, false]);
      }
    };
    if (this.#linked.size) search('');
    return linked;
  }

  #saveChanges() {
    return this.#write((transaction, journal, paths) => {
      const changed = [...paths, ...this.#findLinked(new Map(paths))];
      const store = transaction.objectStore(STORE);
      for (const [path, isWhole] of changed) {
        const type = this.fs.stat(path)?.type;
        if (isWhole || type !== 'dir') this.#forget(store, path);
        if (isWhole || !type) journal.add([path, REMOVED]);
        if (type) this.#add(store, journal, path, isWhole);
      }
      for (const directory of new Set(changed.map(([path]) => path.slice(0, path.lastIndexOf('/'))))) {
        if (this.fs.stat(directory)?.type === 'dir' && directory) this.#add(store, journal, directory);
      }
    });
  }

  #compact() {
    clearTimeout(this.#compaction);
    return this.#write((transaction, journal) => {
      const store = transaction.objectStore(STORE);
      store.clear();
      transaction.objectStore(JOURNAL).clear();
      this.#separate.clear();
      this.#sizes = [];
      this.#addAll(store, journal, '/');
    });
  }

  flush = async () => {
    try {
      if (this.#isSparse) await this.#compact().catch(() => this.#saveChanges());
      else await this.#saveChanges();
    } catch (error) {
      this.onFailure?.(error);
      throw error;
    }
  };

  markChanged = (path, isWhole = false) => {
    if (path === '/') return;
    const { type, nlink, ino } = this.fs.stat(path) ?? {};
    if (type === 'file' && nlink > 1) this.#linked.add(ino);
    if (REBUILT.test(path)) return;
    this.#changed.set(path, isWhole || this.#changed.get(path));
    this.#timer ??= setTimeout(() => this.flush().catch(() => {}), Math.max(0, this.#lastSave + SAVE_DELAY - Date.now()));
  };

  forgetChanges() {
    clearTimeout(this.#compaction);
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#changed.clear();
  }
}

export const openProject = (name, initialFiles) => new StoredProject(name).load(initialFiles);
