const BLOCK = 512;
const WINDOW = 1 << 20;
const TYPES = { 0: 'file', '\0': 'file', 2: 'symlink', 5: 'dir' };

const decoder = new TextDecoder();
const missing = (path) => Object.assign(new Error(`${path} does not exist`), { code: 'ENOENT' });

class Window {
  #handle;
  #start = 0;
  #data = new Uint8Array(0);

  constructor(handle) {
    this.#handle = handle;
  }

  read(at, length) {
    if (at < this.#start || at + length > this.#start + this.#data.length) {
      const data = new Uint8Array(Math.max(WINDOW, length));
      this.#data = data.subarray(0, this.#handle.read(data, { at }));
      this.#start = at;
    }
    return this.#data.subarray(at - this.#start, at - this.#start + length);
  }
}

const textOf = (bytes) => {
  const end = bytes.indexOf(0);
  return decoder.decode(end < 0 ? bytes : bytes.subarray(0, end));
};

const extended = (bytes) => Object.fromEntries(decoder.decode(bytes).split('\n').filter(Boolean).map((line) => {
  const [name, ...value] = line.slice(line.indexOf(' ') + 1).split('=');
  return [name, value.join('=')];
}));

export function readTarball(handle) {
  const window = new Window(handle);
  const root = { type: 'dir', children: new Map() };
  const total = handle.getSize();
  let modified = 0;
  let next = {};

  const add = (path, entry) => {
    const names = path.split('/').filter(Boolean).slice(1);
    if (!names.length) return;
    let directory = root;
    for (const name of names.slice(0, -1)) {
      if (!directory.children.has(name)) directory.children.set(name, { type: 'dir', children: new Map() });
      directory = directory.children.get(name);
    }
    if (entry.type !== 'dir' || !directory.children.has(names.at(-1))) directory.children.set(names.at(-1), entry);
  };

  for (let at = 0; at + BLOCK <= total;) {
    const header = window.read(at, BLOCK);
    if (!header[0]) break;
    const type = String.fromCharCode(header[156]);
    const size = Number(next.size ?? parseInt(textOf(header.subarray(124, 136)), 8));
    const content = at + BLOCK;
    if (type === 'x') next = extended(window.read(content, size));
    else if (type in TYPES) {
      const prefix = textOf(header.subarray(345, 500));
      const path = next.path ?? (prefix ? `${prefix}/` : '') + textOf(header.subarray(0, 100));
      modified = Math.max(modified, parseInt(textOf(header.subarray(136, 148)), 8));
      if (TYPES[type] === 'dir') add(path, { type: 'dir', children: new Map() });
      else if (TYPES[type] === 'symlink') add(path, { type: 'symlink', target: next.linkpath ?? textOf(header.subarray(157, 257)) });
      else add(path, { type: 'file', content, size, isExecutable: Boolean(parseInt(textOf(header.subarray(100, 108)), 8) & 0o100) });
      next = {};
    }
    at = content + Math.ceil(size / BLOCK) * BLOCK;
  }
  return { root, modified };
}

export class TarballFiles {
  #open;
  #opened;

  constructor(open) {
    this.#open = open;
  }

  async #tarball() {
    this.#opened ??= this.#open().then((handle) => ({ handle, root: readTarball(handle).root }));
    return this.#opened;
  }

  async #find(path) {
    let { root: entry } = await this.#tarball();
    for (const name of path.split('/').filter(Boolean)) {
      entry = entry.children?.get(name);
      if (!entry) throw missing(path);
    }
    return entry;
  }

  async getattr(path) {
    const { type, size, isExecutable, target } = await this.#find(path);
    if (type === 'dir') return { type, mode: 0o555 };
    return { type, mode: type === 'symlink' ? 0o777 : isExecutable ? 0o555 : 0o444, size: type === 'symlink' ? target.length : size, mtime: 1 };
  }

  async readdir(path) {
    const { children } = await this.#find(path);
    return [...children].map(([name, { type }]) => ({ name, type }));
  }

  async readlink(path) {
    return (await this.#find(path)).target;
  }

  async open(path) {
    const { content, size } = await this.#find(path);
    const { handle } = await this.#tarball();
    return {
      getattr: () => this.getattr(path),
      read: (offset, length) => {
        const data = new Uint8Array(Math.max(0, Math.min(length, size - offset)));
        handle.read(data, { at: content + offset });
        return data;
      },
    };
  }

  async text(path) {
    const { size } = await this.#find(path);
    return decoder.decode((await this.open(path)).read(0, size));
  }
}
