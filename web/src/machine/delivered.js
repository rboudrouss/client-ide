import { files } from 'virtual:machine-files';
import { fetchPersistently } from '../network/persistent-fetch.js';

const PROGRAM = /^\/programs\/|\.sh$/;
const TIME_LIMIT = 300_000;

export const DELIVERED = '/usr/lib/client-ide/site';
export const siteAddress = (path) => new URL(`/${path}`, self.location.origin).href;

const missing = (path) => Object.assign(new Error(`${path} is not a file of the site`), { code: 'ENOENT' });

async function download(path, size, onOtherVersion) {
  const response = await fetchPersistently(siteAddress(path.slice(1)), { method: 'GET', headers: new Headers() });
  if (!response.ok) throw new Error(`${response.url}: ${response.status}`);
  const content = new Uint8Array(await response.arrayBuffer());
  if (content.length === size) return content;
  onOtherVersion();
  throw new Error(`${response.url} is of another version`);
}

class SiteFiles {
  #sizes = new Map(Object.entries(files).map(([path, size]) => [`/${path}`, size]));
  #directories = new Map([['/', new Map()]]);
  #contents = new Map();
  #onOtherVersion;

  constructor(onOtherVersion) {
    this.#onOtherVersion = onOtherVersion;
    for (const path of this.#sizes.keys()) this.#list(path, 'file');
  }

  #list(path, type) {
    const end = path.lastIndexOf('/');
    const directory = path.slice(0, end) || '/';
    if (!this.#directories.has(directory)) {
      this.#directories.set(directory, new Map());
      this.#list(directory, 'dir');
    }
    this.#directories.get(directory).set(path.slice(end + 1), type);
  }

  getattr(path) {
    if (this.#directories.has(path)) return { type: 'dir', mode: 0o755 };
    if (!this.#sizes.has(path)) throw missing(path);
    return { type: 'file', mode: PROGRAM.test(path) ? 0o755 : 0o644, size: this.#sizes.get(path) };
  }

  readdir(path) {
    if (!this.#directories.has(path)) throw missing(path);
    return [...this.#directories.get(path)].map(([name, type]) => ({ name, type }));
  }

  open(path) {
    const attributes = this.getattr(path);
    return {
      getattr: () => attributes,
      read: async (offset, length) => (await this.#content(path)).subarray(offset, offset + length),
    };
  }

  #content(path) {
    if (!this.#contents.has(path)) {
      const content = download(path, this.#sizes.get(path), this.#onOtherVersion);
      this.#contents.set(path, content);
      content.catch(() => this.#contents.delete(path));
    }
    return this.#contents.get(path);
  }
}

export const mountDelivered = (vm, onOtherVersion) => vm.mount(DELIVERED, new SiteFiles(onOtherVersion), { readOnly: true, requestTimeout: TIME_LIMIT });
