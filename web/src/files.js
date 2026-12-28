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
const PROJECT_CHANGES = { create: FileChangeType.ADDED, mkdir: FileChangeType.ADDED, symlink: FileChangeType.ADDED, remove: FileChangeType.DELETED };
const WATCHED_CHANGES = { created: FileChangeType.ADDED, deleted: FileChangeType.DELETED, changed: FileChangeType.UPDATED };

const fail = (code) => {
  throw FileSystemProviderError.create(code, ERRORS[code] ?? FileSystemProviderErrorCode.Unknown);
};

export class GuestFiles {
  #machine;
  #changes = new vscode.EventEmitter();
  capabilities;
  onDidChangeCapabilities = new vscode.EventEmitter().event;
  onDidChangeFile = this.#changes.event;

  constructor(machine) {
    this.#machine = machine;
    this.capabilities = FileSystemProviderCapabilities.FileReadWrite | FileSystemProviderCapabilities.PathCaseSensitive | (machine.canWrite ? 0 : FileSystemProviderCapabilities.Readonly);
    machine.on('changes', (changes) => this.#changes.fire(changes.map(({ type, path }) => ({ type: PROJECT_CHANGES[type] ?? FileChangeType.UPDATED, resource: vscode.Uri.file(path) }))));
  }

  #isInProject = (path) => path === this.#machine.root || path.startsWith(`${this.#machine.root}/`);

  #changed(type, path) {
    if (!this.#isInProject(path)) this.#changes.fire([{ type, resource: vscode.Uri.file(path) }]);
  }

  async #call(method, ...args) {
    try {
      return await this.#machine.files[method](...args);
    } catch (error) {
      return fail(error.code);
    }
  }

  watch({ path }) {
    if (this.#isInProject(path)) return { dispose() {} };
    const stopped = this.#machine.files.watch(path, ({ type, name }) => this.#changed(WATCHED_CHANGES[type], name ? `${path}/${name}` : path)).catch(() => () => {});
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
    if (!recursive && (await this.#call('lstat', path)).type === 'dir' && (await this.#call('readdir', path)).length) fail('ENOTEMPTY');
    await this.#call('remove', path);
    this.#changed(FileChangeType.DELETED, path);
  }

  async rename(from, to, { overwrite }) {
    const { files } = this.#machine;
    if (!overwrite && await files.lstat(to.path).catch(() => undefined)) fail('EEXIST');
    await files.rename(from.path, to.path).catch(async ({ code }) => {
      if (code !== 'EXDEV') fail(code);
      await this.#call('write', to.path, await this.#call('read', from.path));
      await this.#call('remove', from.path);
    });
    this.#changed(FileChangeType.DELETED, from.path);
    this.#changed(FileChangeType.ADDED, to.path);
  }
}
