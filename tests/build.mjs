import { join } from 'node:path';
import { startVm } from '../vm/vm.mjs';

const [out, sources] = process.argv.slice(2);

const { vm, run } = await startVm({
  out,
  mounts: { '/mnt/sources': sources, '/mnt/bench': join(import.meta.dirname, '../bench') },
  packages: ['clang22', 'lld22', 'musl-dev', 'g++', 'make'],
});

let failures = 0;
const test = async (name, command, expected = '') => {
  const { exitCode, stdout, stderr, ms } = await run(command);
  const passed = exitCode === 0 && stdout === expected;
  if (!passed) failures++;
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name} (${(ms / 1000).toFixed(2)} s)`);
  if (!passed) console.log(`exit ${exitCode}\n${stdout}${stderr}`);
};

await test('the WASI tools come first', 'for tool in clang cc c++ ld.lld; do command -v $tool; done',
  ['clang', 'cc', 'c++', 'ld.lld'].map((name) => `/opt/wasm/bin/${name}\n`).join(''));
await test('a login shell has them too', 'sh -lc "command -v clang"', '/opt/wasm/bin/clang\n');
await test('C, compiled and linked in one command', 'cc -O2 /mnt/bench/hello.c -o hello-c');
await test('the C program runs', './hello-c > hello.txt && [ -s hello.txt ]');
await test('C++', 'c++ -O2 /mnt/bench/hello.cpp -o hello-cpp');
await test('the C++ program runs', './hello-cpp > hello.txt && [ -s hello.txt ]');
await test('GNU ld, emulated', 'cc -O2 --ld-path=/usr/bin/ld /mnt/bench/hello.c -o hello-gnu && ./hello-gnu > hello.txt');
await test('lld gives the same program as the emulated one',
  'cc -c /mnt/bench/hello.cpp -o hello.o && c++ hello.o -o wasm && c++ --ld-path=/usr/bin/ld.lld hello.o -o emulated && cmp wasm emulated');
await test('a missing header is an error', 'echo "#include <missing.h>" | cc -xc - -c -o missing.o 2> error.txt; [ $? = 1 ] && grep -q missing.h error.txt');
await test('an undefined symbol is an error', 'echo "int f(void); int main(void) { return f(); }" | cc -xc - -o undefined 2> error.txt; [ $? = 1 ] && grep -q "undefined symbol: f" error.txt');
await test('an archive, its symbols, and a program without them', `echo 'int twice(int n) { return 2 * n; }' > twice.c
echo 'int twice(int); int main(void) { return twice(21); }' > main.c
cc -c twice.c && ar rcs libtwice.a twice.o && ranlib libtwice.a && ar t libtwice.a && nm libtwice.a | grep -o 'T twice'
cc main.c -L. -ltwice -o main && strip main && ! nm main 2> /dev/null | grep twice; ./main; echo $?`, 'twice.o\nT twice\n42\n');
await test('make builds Lua', 'cp -r /mnt/sources/lua lua && make -s -C lua posix CC=cc AR="ar rcu" 2> make.txt || { cat make.txt; exit 1; }');
await test('Lua runs', `lua/src/lua -e 'print(_VERSION, 6 * 7)'`, 'Lua 5.4\t42\n');

await vm.stop();
process.exit(failures ? 1 : 0);
