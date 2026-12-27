import {
  FileChangeType, FileSystemProviderCapabilities, FileSystemProviderError, FileSystemProviderErrorCode, FileType,
} from '@codingame/monaco-vscode-files-service-override';
import * as vscode from 'vscode';

const TYPES = { file: FileType.File, dir: FileType.Directory, symlink: FileType.SymbolicLink };
const ERRORS = {
  ENOENT: FileSystemProviderErrorCode.FileNotFound,
  EEXIST: FileSystemProviderErrorCode.FileExists,
  ENOTDIR: FileSystemProviderErrorCode.FileNotADirectory,
  EISDIR: FileSystemProviderErrorCode.FileIsADirectory,
  EACCES: FileSystemProviderErrorCode.NoPermissions,
  EPERM: FileSystemProviderErrorCode.NoPermissions,
  EROFS: FileSystemProviderErrorCode.NoPermissions,
};
const CHANGES = { create: FileChangeType.ADDED, mkdir: FileChangeType.ADDED, symlink: FileChangeType.ADDED, remove: FileChangeType.DELETED };

const fail = (code) => {
  throw FileSystemProviderError.create(code, ERRORS[code] ?? FileSystemProviderErrorCode.Unknown);
};

class ProjectFiles {
  #fs;
  #root;
  #changes = new vscode.EventEmitter();
  onDidChangeFile = this.#changes.event;

  constructor(fs, root) {
    this.#fs = fs;
    this.#root = root;
    fs.onChange(({ type, path, to }) => {
      if (type === 'rename') this.#changed([FileChangeType.DELETED, path], [FileChangeType.ADDED, to]);
      else this.#changed([CHANGES[type] ?? FileChangeType.UPDATED, path]);
    });
  }

  #changed(...changes) {
    this.#changes.fire(changes.map(([type, path]) => ({ type, resource: vscode.Uri.file(this.#root + path) })));
  }

  #path(resource) {
    if (resource.path === this.#root) return '/';
    if (!resource.path.startsWith(`${this.#root}/`)) fail('ENOENT');
    return resource.path.slice(this.#root.length);
  }

  #call(method, ...args) {
    try {
      return this.#fs[method](...args);
    } catch (error) {
      return fail(error.code);
    }
  }

  #target(path) {
    const { type } = this.#call('getattr', path);
    if (type !== 'symlink') return path;
    const link = this.#fs.readlink(path);
    const { pathname } = new URL(link, `file://${this.#root}${path}`);
    return this.#path({ path: decodeURI(pathname) });
  }

  watch() {
    return { dispose() {} };
  }

  async stat(resource) {
    const path = this.#path(resource);
    const link = this.#call('getattr', path).type === 'symlink';
    const { type, size = 0, mtimeMs = 0, ctimeMs = 0 } = this.#call('getattr', this.#target(path));
    return { type: TYPES[type] | (link ? FileType.SymbolicLink : 0), size, mtime: mtimeMs, ctime: ctimeMs };
  }

  async readdir(resource) {
    return this.#call('readdir', this.#target(this.#path(resource))).map(({ name, type }) => [name, TYPES[type]]);
  }

  async readFile(resource) {
    return this.#call('readFile', this.#target(this.#path(resource)));
  }

  async writeFile(resource, content, { create, overwrite }) {
    const path = this.#path(resource);
    const existing = this.#fs.stat(path);
    if (!existing && !create) fail('ENOENT');
    if (existing && !overwrite) fail('EEXIST');
    this.#call('writeFile', existing ? this.#target(path) : path, content, { mode: existing?.mode ?? 0o644 });
    this.#changed([existing ? FileChangeType.UPDATED : FileChangeType.ADDED, path]);
  }

  async mkdir(resource) {
    const path = this.#path(resource);
    this.#call('mkdir', path, 0o755);
    this.#changed([FileChangeType.ADDED, path]);
  }

  async delete(resource, { recursive }) {
    const path = this.#path(resource);
    this.#call('rm', path, { recursive });
    this.#changed([FileChangeType.DELETED, path]);
  }

  async rename(from, to, { overwrite }) {
    const [source, target] = [this.#path(from), this.#path(to)];
    if (!overwrite && this.#fs.exists(target)) fail('EEXIST');
    this.#call('move', source, target);
    this.#changed([FileChangeType.DELETED, source], [FileChangeType.ADDED, target]);
  }
}

class SystemFiles {
  #machine;
  #changes = new vscode.EventEmitter();
  onDidChangeFile = this.#changes.event;

  constructor(machine) {
    this.#machine = machine;
  }

  #changed(type, path) {
    this.#changes.fire([{ type, resource: vscode.Uri.file(path) }]);
  }

  async #call(method, ...args) {
    try {
      return await this.#machine[method](...args);
    } catch (error) {
      return fail(error.code);
    }
  }

  watch({ path }) {
    const types = { created: FileChangeType.ADDED, deleted: FileChangeType.DELETED, changed: FileChangeType.UPDATED };
    const stopped = this.#machine.watch(path, ({ type, name }) => this.#changed(types[type], name ? `${path}/${name}` : path)).catch(() => () => {});
    return { dispose: async () => (await stopped)() };
  }

  async stat({ path }) {
    const link = await this.#call('lstat', path);
    const isLink = link.type === 'symlink';
    const { type, size, mtimeMs, ctimeMs } = isLink ? await this.#call('stat', path) : link;
    return { type: (TYPES[type] ?? FileType.Unknown) | (isLink ? FileType.SymbolicLink : 0), size, mtime: mtimeMs, ctime: ctimeMs };
  }

  async readdir({ path }) {
    return (await this.#call('readdir', path)).map(({ name, type }) => [name, TYPES[type] ?? FileType.Unknown]);
  }

  async readFile({ path }) {
    return this.#call('read', path);
  }

  async writeFile({ path }, content, { create, overwrite }) {
    await this.#call('write', path, content, { create, exclusive: create && !overwrite });
    this.#changed(FileChangeType.UPDATED, path);
  }

  async mkdir({ path }) {
    await this.#call('mkdir', path);
    this.#changed(FileChangeType.ADDED, path);
  }

  async delete({ path }, { recursive }) {
    await this.#remove(path, recursive);
    this.#changed(FileChangeType.DELETED, path);
  }

  async #remove(path, recursive) {
    const { type } = await this.#call('lstat', path);
    if (type !== 'dir') return this.#call('unlink', path);
    if (recursive) for (const { name } of await this.#call('readdir', path)) await this.#remove(`${path}/${name}`, true);
    return this.#call('rmdir', path);
  }

  async rename(from, to, { overwrite }) {
    if (!overwrite && await this.#machine.lstat(to.path).catch(() => undefined)) fail('EEXIST');
    await this.#call('rename', from.path, to.path);
    this.#changed(FileChangeType.DELETED, from.path);
    this.#changed(FileChangeType.ADDED, to.path);
  }
}

export class GuestFiles {
  #root;
  #project;
  #system;
  #changes = new vscode.EventEmitter();
  capabilities = FileSystemProviderCapabilities.FileReadWrite | FileSystemProviderCapabilities.PathCaseSensitive;
  onDidChangeCapabilities = new vscode.EventEmitter().event;
  onDidChangeFile = this.#changes.event;

  constructor(fs, root, machine) {
    this.#root = root;
    this.#project = new ProjectFiles(fs, root);
    this.#system = new SystemFiles(machine);
    for (const { onDidChangeFile } of [this.#project, this.#system]) onDidChangeFile((changes) => this.#changes.fire(changes));
  }

  #provider({ path }) {
    return path === this.#root || path.startsWith(`${this.#root}/`) ? this.#project : this.#system;
  }

  watch = (resource, options) => this.#provider(resource).watch(resource, options);
  stat = (resource) => this.#provider(resource).stat(resource);
  readdir = (resource) => this.#provider(resource).readdir(resource);
  readFile = (resource) => this.#provider(resource).readFile(resource);
  writeFile = (resource, content, options) => this.#provider(resource).writeFile(resource, content, options);
  mkdir = (resource) => this.#provider(resource).mkdir(resource);
  delete = (resource, options) => this.#provider(resource).delete(resource, options);

  async rename(from, to, options) {
    const provider = this.#provider(from);
    if (provider === this.#provider(to)) return provider.rename(from, to, options);
    await this.writeFile(to, await this.readFile(from), { create: true, overwrite: options.overwrite });
    return this.delete(from, { recursive: false });
  }
}
