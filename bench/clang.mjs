import { join } from 'node:path';
import { startVm } from '../vm/vm.mjs';

const [out, sources, runs = '3'] = process.argv.slice(2);
const RUNS = Number(runs);

const CASES = [
  { name: 'hello.c -O2', source: '/mnt/bench/hello.c', driver: 'clang-22', flags: '-O2' },
  { name: 'lvm.c (Lua) -O2', source: '/mnt/sources/lua/src/lvm.c', driver: 'clang-22', flags: '-O2' },
  { name: 'hello.cpp -O0', source: '/mnt/bench/hello.cpp', driver: 'clang++-22', flags: '-O0' },
  { name: 'hello.cpp -O2', source: '/mnt/bench/hello.cpp', driver: 'clang++-22', flags: '-O2' },
  { name: 'sqlite3.c -O0', source: '/mnt/sources/sqlite/sqlite3.c', driver: 'clang-22', flags: '-O0' },
  { name: 'sqlite3.c -O2', source: '/mnt/sources/sqlite/sqlite3.c', driver: 'clang-22', flags: '-O2' },
];

const boot = () => startVm({
  apkCache: join(out, '../apk-cache'),
  mounts: { '/mnt/wasm': out, '/mnt/sources': sources, '/mnt/bench': import.meta.dirname },
  packages: ['clang22', 'lld22', 'musl-dev', 'g++'],
});

const seconds = (ms) => (ms / 1000).toFixed(2);
const rows = [];
for (const { name, source, driver, flags } of CASES) {
  const { vm, check } = await boot();
  const { stderr } = await check(`${driver} -### -Qn ${flags} -c ${source} -o OUTPUT.o`);
  const [program, ...args] = stderr.split('\n').find((line) => line.includes('"-cc1"')).trim().split(' ');
  const command = (compiler, output) => `${compiler} ${args.join(' ').replace('"OUTPUT.o"', output)}`;

  const times = { emulated: [], wasm: [] };
  for (let i = 0; i < RUNS; i++) times.emulated.push((await check(command(program, 'emulated.o'))).ms);
  for (let i = 0; i < RUNS + 1; i++) times.wasm.push((await check(command('/mnt/wasm/bin/clang', 'wasm.o'))).ms);
  const same = (await vm.exec('cmp', ['emulated.o', 'wasm.o'])).exitCode === 0;
  rows.push({
    case: name,
    'emulated (s)': times.emulated.map(seconds).join(' '),
    'wasm (s)': times.wasm.map(seconds).join(' '),
    'same object': same,
  });
  console.log(JSON.stringify(rows.at(-1)));
  await vm.stop();
}
console.table(rows);
process.exit(0);
