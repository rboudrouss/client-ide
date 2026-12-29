import { basename, dirname } from '@jspm/core/nodelibs/path';

const BULKY = ['node_modules', '_build', '__pycache__', '.venv', 'venv'];
const isSkipped = (name) => BULKY.includes(name) || name === '.DS_Store' || name.endsWith('.crswap');
const LARGEST = 2 ** 29;
const SCRIPT = [0x23, 0x21];
const TOP = '.';
const AT_ONCE = 16;

const digestOf = async (content) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', content), 0, 12), (byte) => byte.toString(16).padStart(2, '0')).join('');
const except = (key, ...expected) => (error) => {
  if (!expected.includes(error[key])) throw error;
};
const orMissing = except('name', 'NotFoundError', 'TypeMismatchError');
const orNotEmpty = except('name', 'NotFoundError', 'TypeMismatchError', 'InvalidModificationError');
const orAbsent = except('code', 'ENOENT', 'ENOTDIR', 'EISDIR');
const orThere = except('code', 'EEXIST');
const orUsed = except('code', 'ENOENT', 'ENOTDIR', 'ENOTEMPTY');

export class Folder {
  #root;

  constructor(root) {
    this.#root = root;
  }

  async #directory(path, options) {
    let directory = this.#root;
    if (path !== TOP) for (const name of path.split('/')) directory = await directory.getDirectoryHandle(name, options);
    return directory;
  }

  async read(path) {
    try {
      const handle = await (await this.#directory(dirname(path))).getFileHandle(basename(path));
      return await handle.getFile();
    } catch (error) {
      return orMissing(error);
    }
  }

  async write(path, content) {
    const handle = await (await this.#directory(dirname(path), { create: true })).getFileHandle(basename(path), { create: true });
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
    return handle.getFile();
  }

  async remove(path) {
    try {
      await (await this.#directory(dirname(path))).removeEntry(basename(path));
      for (let directory = dirname(path); directory !== TOP; directory = dirname(directory)) {
        if (!(await (await this.#directory(directory)).keys().next()).done) return;
        await (await this.#directory(dirname(directory))).removeEntry(basename(directory));
      }
    } catch (error) {
      orNotEmpty(error);
    }
  }

  async #entries(path, isKept) {
    const entries = [];
    for await (const [name, handle] of (await this.#directory(path)).entries()) {
      const child = path === TOP ? name : `${path}/${name}`;
      if (isKept(child)) entries.push([child, handle]);
    }
    return entries;
  }

  async files(isKept, path = TOP) {
    const entries = await this.#entries(path, isKept);
    const found = await Promise.all(entries.map(async ([child, handle]) => (handle.kind === 'directory' ? this.files(isKept, child) : [[child, await handle.getFile()]])));
    return found.flat();
  }

  isEmpty = async (isKept) => !(await this.#entries(TOP, isKept)).length;
}

export class Project {
  #machine;
  #files;
  #root;

  constructor(machine) {
    this.#machine = machine;
    this.#files = machine.files;
    this.#root = machine.root;
  }

  async read(path) {
    const at = `${this.#root}/${path}`;
    const { type } = await this.#files.lstat(at).catch(orAbsent) ?? {};
    return type === 'file' ? this.#files.read(at).catch(orAbsent) : undefined;
  }

  async #makeDirectory(path) {
    if (path === TOP || await this.#files.lstat(`${this.#root}/${path}`).catch(orAbsent)) return;
    await this.#makeDirectory(dirname(path));
    await this.#files.mkdir(`${this.#root}/${path}`).catch(orThere);
  }

  async write(path, content) {
    const at = `${this.#root}/${path}`;
    const isNew = !await this.#files.lstat(at).catch(orAbsent);
    if (isNew) await this.#makeDirectory(dirname(path));
    await this.#files.write(at, content);
    if (isNew && SCRIPT.every((byte, i) => content[i] === byte)) await this.#files.chmod(at, 0o755);
  }

  async remove(path) {
    await this.#files.remove(`${this.#root}/${path}`).catch(orAbsent);
    for (let directory = dirname(path); directory !== TOP; directory = dirname(directory)) {
      if ((await this.#files.readdir(`${this.#root}/${directory}`).catch(orAbsent) ?? [0]).length) return;
      await this.#files.remove(`${this.#root}/${directory}`).catch(orUsed);
    }
  }

  files = async (isKept) => new Map((await this.#machine.projectFiles(BULKY)).filter(({ path }) => isKept(path)).map(({ path, content }) => [path, content]));
  isEmpty = async (isKept) => !(await this.#files.readdir(this.#root)).some(({ name }) => isKept(name));
}

export class Sync {
  #folder;
  #project;
  #known;
  #report;
  #turn = Promise.resolve();

  constructor({ folder, project, known, report }) {
    this.#folder = folder;
    this.#project = project;
    this.#known = known;
    this.#report = report;
  }

  isKept = (path) => path.split('/').every((name, i, names) => !isSkipped(name)
    && !(name === 'target' && this.#known.has([...names.slice(0, i), 'Cargo.toml'].join('/'))));

  #inTurn(action) {
    const done = this.#turn.then(action);
    this.#turn = done.catch(() => {});
    return done;
  }

  #hasChanged(path, file) {
    const known = this.#known.get(path);
    return known ? !file || file.lastModified !== known.modified || file.size !== known.size : Boolean(file);
  }

  async #compare(path) {
    const known = this.#known.get(path)?.digest;
    const [file, mine] = await Promise.all([this.#folder.read(path), this.#project.read(path)]);
    const mineDigest = mine && await digestOf(mine);
    const theirs = this.#hasChanged(path, file) ? file && new Uint8Array(await file.arrayBuffer()) : undefined;
    const theirDigest = theirs ? await digestOf(theirs) : file && known;
    return { path, file, mine, theirs, mineDigest, theirDigest, isMineNew: mineDigest !== known, isTheirsNew: theirDigest !== known };
  }

  #remember(path, file, digest) {
    if (file) this.#known.set(path, { modified: file.lastModified, size: file.size, digest });
    else this.#known.delete(path);
  }

  async #toProject({ path, file, theirs, theirDigest }) {
    if (file) await this.#project.write(path, theirs ?? new Uint8Array(await file.arrayBuffer()));
    else await this.#project.remove(path);
    this.#remember(path, file, theirDigest);
  }

  async #toFolder({ path, mine, mineDigest }) {
    if (mine) this.#remember(path, await this.#folder.write(path, mine), mineDigest);
    else {
      await this.#folder.remove(path);
      this.#remember(path);
    }
  }

  async #updateOne(path) {
    const difference = await this.#compare(path);
    const { file, mine, mineDigest, theirDigest, isMineNew, isTheirsNew } = difference;
    if (mineDigest === theirDigest) this.#remember(path, file, theirDigest);
    else if (!isMineNew || (isTheirsNew && !mine)) await this.#toProject(difference);
    else if (!isTheirsNew || !file) await this.#toFolder(difference);
    else return path;
    return undefined;
  }

  async #forEach(paths, action) {
    const waiting = [...paths], results = [];
    const total = waiting.length;
    const work = async () => {
      while (waiting.length) {
        const path = waiting.pop();
        try {
          results.push(await action(path));
        } catch (error) {
          if (error.name === 'NotAllowedError') throw error;
          this.#report.failure(path, error);
        }
        this.#report.progress(total - waiting.length, total);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    return results;
  }

  async #refuseToEmpty() {
    if (await this.#folder.isEmpty(this.isKept) || await this.#project.isEmpty(this.isKept)) throw new Error('one of the two is empty: nothing was deleted from the other');
  }

  async #update(paths) {
    if (this.#known.size && paths.size) await this.#refuseToEmpty();
    const conflicts = (await this.#forEach(paths, (path) => this.#updateOne(path))).filter(Boolean);
    if (!conflicts.length) return;
    const isFolderKept = await this.#report.conflict(conflicts) === 'folder';
    await this.#forEach(conflicts, async (path) => {
      const difference = await this.#compare(path);
      await (isFolderKept && difference.file ? this.#toProject(difference) : this.#toFolder(difference));
    });
  }

  #below(paths) {
    const all = new Set();
    for (const path of paths.filter(this.isKept)) {
      all.add(path);
      for (const known of this.#known.keys()) if (known.startsWith(`${path}/`)) all.add(known);
    }
    return all;
  }

  changed = (paths) => this.#inTurn(() => this.#update(this.#below(paths)));

  async #folderFiles() {
    const files = new Map(await this.#folder.files(this.isKept));
    if (files.values().reduce((total, { size }) => total + size, 0) > LARGEST) throw new Error('it is larger than 512 MB');
    return files;
  }

  folderChanged = () => this.#inTurn(async () => {
    const files = await this.#folderFiles();
    const paths = new Set([...files.keys(), ...this.#known.keys()]);
    await this.#update(new Set([...paths].filter((path) => this.#hasChanged(path, files.get(path)))));
  });

  everything = () => this.#inTurn(async () => {
    const [files, mine] = await Promise.all([this.#folderFiles(), this.#project.files(this.isKept)]);
    const paths = [...new Set([...files.keys(), ...mine.keys(), ...this.#known.keys()])];
    const areDifferent = await Promise.all(paths.map(async (path) =>
      this.#hasChanged(path, files.get(path)) || !mine.has(path) || await digestOf(mine.get(path)) !== this.#known.get(path)?.digest));
    await this.#update(new Set(paths.filter((path, i) => areDifferent[i])));
  });
}
