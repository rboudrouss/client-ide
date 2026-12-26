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
};
const CHANGES = { create: FileChangeType.ADDED, mkdir: FileChangeType.ADDED, symlink: FileChangeType.ADDED, remove: FileChangeType.DELETED };

const fail = (code) => {
  throw FileSystemProviderError.create(code, ERRORS[code] ?? FileSystemProviderErrorCode.Unknown);
};

export class GuestFiles {
  #fs;
  #root;
  #changes = new vscode.EventEmitter();
  capabilities = FileSystemProviderCapabilities.FileReadWrite | FileSystemProviderCapabilities.PathCaseSensitive;
  onDidChangeCapabilities = new vscode.EventEmitter().event;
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
