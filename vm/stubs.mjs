import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import { isModule, stubOf } from './stub.mjs';

const [out] = process.argv.slice(2);
const DIRECTORIES = ['bin', 'go/bin', 'go/pkg/tool/linux_wasm', 'rust', 'zig', 'php', 'ruby', 'gcc', 'cmake'];
const MODULES = join(out, 'wasm');
const STUBS = join(out, 'stubs');
const AT_ONCE = 3;
const { BROTLI_PARAM_QUALITY, BROTLI_PARAM_LGWIN, BROTLI_PARAM_SIZE_HINT } = constants;

const link = (target, path) => {
  if (lstatSync(path, { throwIfNoEntry: false })) unlinkSync(path);
  symlinkSync(target, path);
};

const programs = [];
const waiting = [];
const kept = new Set();
mkdirSync(MODULES, { recursive: true });
for (const directory of DIRECTORIES) {
  mkdirSync(join(STUBS, directory), { recursive: true });
  for (const name of readdirSync(join(out, directory))) {
    const path = join(out, directory, name);
    const stub = join(STUBS, directory, name);
    if (lstatSync(path).isSymbolicLink()) {
      link(readlinkSync(path), stub);
      continue;
    }
    const module = readFileSync(path);
    if (!isModule(module)) throw new Error(`${path} is not a WebAssembly module`);
    const file = `${name}.${createHash('sha256').update(module).digest('hex').slice(0, 16)}.wasm`;
    const served = join(MODULES, file);
    if (!existsSync(served)) copyFileSync(path, served);
    if (!existsSync(`${served}.br`)) waiting.push(served);
    kept.add(file).add(`${file}.br`);
    writeFileSync(stub, stubOf(module, `wasm/${file}`));
    chmodSync(stub, 0o755);
    programs.push([name, `wasm/${file}`]);
  }
}
for (const file of readdirSync(MODULES)) if (!kept.has(file)) unlinkSync(join(MODULES, file));

await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let path; (path = waiting.shift()); ) {
    const module = readFileSync(path);
    const compressed = await promisify(brotliCompress)(module, { params: { [BROTLI_PARAM_QUALITY]: 11, [BROTLI_PARAM_LGWIN]: 24, [BROTLI_PARAM_SIZE_HINT]: module.length } });
    writeFileSync(`${path}.part`, compressed);
    renameSync(`${path}.part`, `${path}.br`);
    console.log(`${basename(path)}: ${(module.length / 1e6).toFixed(1)} MB, ${(compressed.length / 1e6).toFixed(1)} compressed`);
  }
}));
writeFileSync(join(out, 'programs.json'), JSON.stringify(Object.fromEntries(programs)));
