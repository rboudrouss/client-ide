import { EXTENSIONS } from '../extensions/paths.js';
import { errorNamed } from '../machine-files.js';

const READING = ['stat', 'lstat', 'readdir', 'read', 'readlink', 'realpath', 'access'];
const CHANGING = ['write', 'mkdir', 'unlink', 'rmdir', 'rename', 'symlink', 'chmod', 'utimes', 'truncate'];
const USING = ['exec', 'spawn', 'connect', 'fetch'];
const PUBLIC = ['/usr/', `${EXTENSIONS}/`];
const [NOT_PERMITTED, NOT_FOUND] = [1, 2];

const refusing = (names) => Object.fromEntries(names.map((name) => [name, async (path) => { throw errorNamed(NOT_PERMITTED, name, path); }]));
const isPublic = (path) => !path.split('/').includes('..') && PUBLIC.some((directory) => path.startsWith(directory));

export function readerOf(project, files) {
  const reading = (operation) => async (path, ...rest) => {
    const { shortcuts } = await project;
    const read = shortcuts.find(operation, [path, ...rest]);
    if (read) return read();
    if (isPublic(path)) return files[operation](path, ...rest);
    throw errorNamed(NOT_FOUND, operation, path);
  };
  return {
    pid: files.pid,
    ...Object.fromEntries(READING.map((name) => [name, reading(name)])),
    ...refusing(CHANGING),
    async watch(path, listener) {
      const { shortcuts } = await project;
      return shortcuts.watch(path, listener) ?? (() => {});
    },
  };
}

export const IDLE_MACHINE = { ...refusing(USING), vsock: { listen() { throw errorNamed(NOT_PERMITTED, 'listen'); } } };
