import { WASI as FileSystemWasi } from '@tybys/wasm-util';

const line = (output) => (text) => output.write(`${text}\n`);

export const createWasi = (fs, process) => ({
  WASI: class WASI extends FileSystemWasi {
    constructor({ version = 'preview1', args, env, preopens, returnOnExit } = {}) {
      super({ version, args, env, preopens, returnOnExit, fs, print: line(process.stdout), printErr: line(process.stderr) });
    }
  },
});
