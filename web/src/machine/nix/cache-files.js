import { fieldOf, informationAt, openArchive, withArchiveAt } from './cache.js';

const CACHE = 'https://cache.nixos.org';
const DIRECTORIES = { '/': ['nar', 'realisations'], '/nar': [], '/realisations': [], '/log': [] };
const DESCRIPTION = 'StoreDir: /nix/store\nWantMassQuery: 1\nPriority: 30\n';
const INFORMATION = /^\/([0-9a-z]{32})\.narinfo$/;
const ARCHIVE = /^\/nar\/([0-9a-z]{32})\.nar$/;
const KEPT_BEHIND = 8 << 20;
const TIME_LIMIT = 300_000;

const encoder = new TextEncoder();
const missing = (path) => Object.assign(new Error(`${path} is not in ${CACHE}`), { code: 'ENOENT' });

class StreamedFile {
  #open;
  #size;
  #reader;
  #chunks = [];
  #start = 0;
  #end = 0;
  #last = Promise.resolve();

  constructor(open, size) {
    this.#open = open;
    this.#size = size;
  }

  read(offset, length) {
    const wanted = Math.min(length, this.#size - offset);
    if (wanted <= 0) return new Uint8Array(0);
    const reading = this.#last.then(() => this.#read(offset, wanted));
    this.#last = reading.catch(() => {});
    return reading;
  }

  async #read(offset, length) {
    if (!this.#reader || offset < this.#start) await this.#restart();
    while (this.#end < offset + length) {
      const { done, value } = await this.#reader.read();
      if (done) throw new Error('the archive is shorter than announced');
      this.#chunks.push({ start: this.#end, data: value });
      this.#end += value.length;
      while (this.#chunks[0].start + this.#chunks[0].data.length < offset - KEPT_BEHIND) this.#chunks.shift();
      this.#start = this.#chunks[0].start;
    }
    const result = new Uint8Array(length);
    for (const { start, data } of this.#chunks) {
      if (start + data.length <= offset || start >= offset + length) continue;
      result.set(data.subarray(Math.max(0, offset - start), offset + length - start), Math.max(0, start - offset));
    }
    return result;
  }

  async #restart() {
    await this.close();
    this.#chunks = [];
    this.#start = this.#end = 0;
    this.#reader = (await this.#open()).getReader();
  }

  async close() {
    await this.#reader?.cancel().catch(() => {});
    this.#reader = undefined;
  }
}

class CacheFiles {
  #informations = new Map();

  #information(hash) {
    if (!this.#informations.has(hash)) {
      const asked = informationAt(`${CACHE}/${hash}.narinfo`);
      this.#informations.set(hash, asked);
      const forget = () => this.#informations.delete(hash);
      asked.then((information) => information ?? forget(), forget);
    }
    return this.#informations.get(hash);
  }

  async #find(path) {
    if (path === '/nix-cache-info') return { text: DESCRIPTION };
    const [, hash] = INFORMATION.exec(path) ?? ARCHIVE.exec(path) ?? [];
    const information = hash && await this.#information(hash);
    if (!information) throw missing(path);
    return ARCHIVE.test(path) ? { information } : { text: withArchiveAt(information, `nar/${hash}.nar`) };
  }

  async getattr(path) {
    if (path in DIRECTORIES) return { type: 'dir', mode: 0o755 };
    const { text, information } = await this.#find(path);
    return { type: 'file', mode: 0o644, size: information ? Number(fieldOf(information, 'NarSize')) : encoder.encode(text).length };
  }

  readdir(path) {
    if (!(path in DIRECTORIES)) throw missing(path);
    return DIRECTORIES[path].map((name) => ({ name, type: 'dir' }));
  }

  async open(path) {
    const { text, information } = await this.#find(path);
    if (information) return new StreamedFile(() => openArchive(`${CACHE}/${fieldOf(information, 'URL')}`, fieldOf(information, 'Compression')), Number(fieldOf(information, 'NarSize')));
    const content = encoder.encode(text);
    return { read: (offset, length) => content.subarray(offset, offset + length) };
  }
}

export const mountCache = (vm) => vm.mount('/run/cache.nixos.org', new CacheFiles(), { readOnly: true, requestTimeout: TIME_LIMIT });
