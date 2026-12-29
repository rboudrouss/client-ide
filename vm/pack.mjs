import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer } from '../tests/lsp.mjs';
import { EXAMPLE } from '../web/src/example.js';
import { GUEST_SERVERS } from '../web/src/servers.js';
import { addressIn } from './stub.mjs';
import { builtUnkernel, PROGRAM_IMPORTS } from './vm.mjs';

const [out, unkernel, tar, image] = process.argv.slice(2);
const { createKernel, FileDisk } = await builtUnkernel(out);
const work = join(dirname(tar), 'image');
const RAW = join(work, 'raw.erofs'), ORDERED = join(work, 'ordered.tar'), LIST = join(work, 'files'), TRACE = join(work, 'trace'), PACKED = join(work, 'packed.erofs');
const PROJECT = '/home/user/project';
const PATH = '/opt/wasm/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
const COMPRESSION = ['-zzstd,level=19', '-C1048576', '-m65536:zstd', '-Efragments'];
const MEGABYTE = 1 << 20;

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * MEGABYTE });
const erofs = (tool, ...args) => run(join(unkernel, 'vendor/toolchain/erofs-utils/bin', `${tool}.erofs`), args);
const python = (script, ...args) => run('python3', ['-I', join(unkernel, 'guest/tools', script), ...args]);
const mkfs = (target, source, ...options) =>
  erofs('mkfs', '--quiet', '--tar=f', '-L', 'kwroot', '-T0', '--mkfs-time', '--preserve-mtime', `--workers=${availableParallelism()}`, ...options, target, source);

const FILES = { ...EXAMPLE, 'hello.cpp': '#include <iostream>\n#include <map>\n#include <string>\n#include <vector>\nint main() { std::cout << "Hello from C++\\n"; }\n' };
const command = (script) => async (vm) => {
  const { exitCode, stdout, stderr } = await vm.exec('bash', ['-ic', script], { cwd: PROJECT, env: { PATH } });
  if (exitCode !== 0) throw new Error(`${script}: exit ${exitCode}\n${stdout}${stderr}`);
};
const languageServer = (name, file, language) => async (vm) => {
  const { command, args = [], env = () => ({}) } = GUEST_SERVERS.find((server) => server.name === name);
  const server = await startServer(vm, command, args, { cwd: PROJECT, env: { PATH, HOME: '/home/user', ...env({}) } });
  const uri = `file://${PROJECT}/${file}`;
  await server.open(uri, language, FILES[file]);
  await server.diagnostics(uri);
  await server.stop();
};
const USES = [
  command('ls -l && cat README.md'),
  command('make && ./hello'),
  languageServer('clangd', 'hello.c', 'c'),
  command('clang++ hello.cpp -o hello-cpp && ./hello-cpp'),
  languageServer('clangd', 'hello.cpp', 'cpp'),
  command('python hello.py'),
  command('pip install --no-index nothing || true'),
  command('python -c "import tkinter; tkinter.Tcl()"'),
  command('dune exec ./hello.exe'),
  languageServer('ocamllsp', 'hello.ml', 'ocaml'),
  command('dune fmt || true'),
  command('go run hello.go'),
  languageServer('gopls', 'hello.go', 'go'),
  command('git init -q && git add hello.c && git -c user.name=a -c user.email=a commit -qm a && git log | cat'),
];

async function recordUses() {
  const { serveWasiPrograms } = await import(pathToFileURL(join(out, 'unkernel/node/wasi.mjs')));
  const disk = new FileDisk(RAW, { readOnly: true });
  let reads = [];
  const recorded = {
    size: disk.size,
    readOnly: true,
    flags: disk.flags,
    read(offset, views) {
      reads.push(`${offset} ${views.reduce((total, { length }) => total + length, 0)}`);
      return disk.read(offset, views);
    },
    write: () => { throw new Error('read-only'); },
  };
  const files = [new Set()];
  const endOfUse = () => {
    writeFileSync(TRACE, `${reads.join('\n')}\n`);
    reads = [];
    python('erofs-trace.py', RAW, TRACE).split('\n').filter((path) => path && !files.some((known) => known.has(path))).forEach((path) => files.at(-1).add(path));
    files.push(new Set());
  };

  const vm = await createKernel({ distro: recorded, memoryMiB: 2048 });
  const compile = (file) => {
    const address = addressIn(file);
    return address && WebAssembly.compile(readFileSync(join(out, address)));
  };
  serveWasiPrograms(vm.vsock, { log: console.error, compile, imports: PROGRAM_IMPORTS });
  await vm.exec('/bin/busybox', ['cp', '/opt/wasm/unkernel/kwwasi', '/usr/lib/kw/kwwasi'], { user: 'root' });
  for (const [path, text] of Object.entries(FILES)) await vm.exec('sh', ['-c', `cat > ${PROJECT}/${path}`], { input: text });
  for (const use of USES) {
    await use(vm);
    endOfUse();
  }
  await vm.stop();
  return files.slice(0, -1).map((paths) => [...paths]);
}

function packOrdered(uses) {
  writeFileSync(LIST, `${uses.flat().join('\n')}\n`);
  const count = python('mktree.py', '--first', LIST, tar, ORDERED).trim();
  mkfs(PACKED, ORDERED, ...COMPRESSION, '--sort=tar', `--nofrag-first=${count}`);
}

function endOf(paths) {
  const ends = paths.flatMap((path) => [...erofs('dump', `--path=/${path}`, '-e', PACKED).matchAll(/^ *\d+:.*\.\. *(\d+) *\|/gm)].map(([, end]) => Number(end)));
  return Math.max(...ends);
}

function writeHeader(prefetch) {
  const { size } = statSync(PACKED);
  const header = Buffer.alloc(128);
  header.write('KWDISTRO');
  header.writeUInt32LE(1, 8);
  header.writeUInt32LE(header.length, 12);
  header.writeBigUInt64LE(BigInt(size), 16);
  header.writeBigUInt64LE(BigInt(prefetch), 24);
  header.write('client-ide', 32);
  const file = openSync(PACKED, 'r+');
  writeSync(file, header, 0, header.length, 0);
  closeSync(file);
}

mkdirSync(work, { recursive: true });
mkfs(RAW, tar, '-Enoinline_data');
const uses = await recordUses();
unlinkSync(RAW);
packOrdered(uses);
const prefetch = endOf(uses[0]);
writeHeader(prefetch);
erofs('fsck', PACKED);
renameSync(PACKED, image);
unlinkSync(ORDERED);
console.log(`${image}: ${(statSync(image).size / 1e6).toFixed(0)} MB, of which ${(prefetch / 1e6).toFixed(1)} for the start; files read by each use: ${uses.map(({ length }) => length).join(', ')}`);
process.exit(0);
