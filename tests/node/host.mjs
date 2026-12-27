import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { Readable, Writable } from 'node:stream';
import { workerData } from 'node:worker_threads';
import { NodeHost } from '../../web/src/node/host.js';

const TYPES = [['isFile', 'file'], ['isDirectory', 'dir'], ['isSymbolicLink', 'symlink'], ['isSocket', 'socket'], ['isFIFO', 'fifo'], ['isCharacterDevice', 'char'], ['isBlockDevice', 'block']];
const typeOf = (entry) => TYPES.find(([is]) => entry[is]())[1];
const describe = (status) => ({ ...status, type: typeOf(status) });

const files = {
  ...Object.fromEntries(['readlink', 'realpath', 'unlink', 'rmdir', 'mkdir', 'chmod', 'access', 'rename', 'symlink', 'truncate'].map((name) => [name, (...args) => fs[name](...args)])),
  stat: async (path) => describe(await fs.stat(path)),
  lstat: async (path) => describe(await fs.lstat(path)),
  utimes: (path, atime, mtime) => fs.utimes(path, atime / 1000, mtime / 1000),
  readdir: async (path) => (await fs.readdir(path, { withFileTypes: true })).map((entry) => ({ name: entry.name, type: typeOf(entry) })),
  read: async (path, offset = 0, size = Infinity) => new Uint8Array((await fs.readFile(path)).subarray(offset, offset + size)),
  async write(path, data, { create = true, exclusive, truncate = true, append, mode, offset = 0 } = {}) {
    const flags = fs.constants.O_WRONLY | (create && fs.constants.O_CREAT) | (exclusive && fs.constants.O_EXCL) | (truncate && fs.constants.O_TRUNC) | (append && fs.constants.O_APPEND);
    const file = await fs.open(path, flags, mode);
    await file.write(data, 0, data.length, append ? null : offset);
    await file.close();
  },
};

const machine = {
  async spawn(file, args, { cwd, env }) {
    const child = spawn(file, args, { cwd, env });
    await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject));
    return {
      pid: child.pid,
      stdin: Writable.toWeb(child.stdin),
      stdout: Readable.toWeb(child.stdout),
      stderr: Readable.toWeb(child.stderr),
      kill: (signal) => child.kill(signal),
      ended: new Promise((resolve) => child.once('close', (code, signal) => resolve(signal ? { type: 'signal', signal: 15 } : { type: 'exit', code }))),
    };
  },
  async exec(file, args, options) {
    const { stdin, stdout, stderr, ended } = await machine.spawn(file, args, options);
    const writer = stdin.getWriter();
    if (options.input) await writer.write(typeof options.input === 'string' ? new TextEncoder().encode(options.input) : options.input);
    await writer.close();
    const [out, errors] = await Promise.all([stdout, stderr].map(async (stream) => new Uint8Array(await new Response(stream).arrayBuffer())));
    const { type, code, signal } = await ended;
    return { stdout: out, stderr: errors, exitCode: type === 'exit' ? code : null, signal: type === 'exit' ? null : signal };
  },
};

workerData.port.postMessage(null);
const port = new NodeHost(Promise.resolve(machine), files).openPort();
workerData.port.postMessage(port, [port]);
