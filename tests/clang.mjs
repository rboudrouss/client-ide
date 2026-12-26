import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { startVm } from '../vm/vm.mjs';

const [out, sources] = process.argv.slice(2);
const LUA = readdirSync(join(sources, 'lua/src')).filter((name) => name.endsWith('.c'));
const CASES = [
  ...LUA.map((name) => ({ driver: 'clang', flags: '-O2 -DLUA_USE_POSIX', source: `/mnt/sources/lua/src/${name}` })),
  ...['-O0', '-O2 -g', '-O3'].map((flags) => ({ driver: 'clang++', flags, source: '/mnt/bench/hello.cpp' })),
];

const { vm, run, check } = await startVm({
  apkCache: join(out, '../apk-cache'),
  mounts: { '/mnt/wasm': out, '/mnt/sources': sources, '/mnt/bench': join(import.meta.dirname, '../bench') },
  packages: ['clang22', 'lld22', 'musl-dev', 'g++'],
});

let failures = 0;
const report = (passed, name) => {
  if (!passed) failures++;
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name}`);
};

for (const { driver, flags, source } of CASES) {
  const options = `-Qn -resource-dir /usr/lib/llvm22/lib/clang/22 ${flags} -c ${source}`;
  await check(`${driver}-22 ${options} -o emulated.o`);
  await check(`/mnt/wasm/bin/${driver} ${options} -o wasm.o`);
  report((await run('cmp emulated.o wasm.o')).exitCode === 0, `${driver} ${flags} ${source}: same object`);
}

const objects = LUA.filter((name) => name !== 'luac.c').map((name) => name.replace('.c', '.o')).join(' ');
await check(`for f in ${objects}; do /mnt/wasm/bin/clang -O2 -DLUA_USE_POSIX -c /mnt/sources/lua/src/\${f%.o}.c -o $f || exit 1; done`);
await check(`clang-22 -fuse-ld=lld ${objects} -lm -o lua`);
const { stdout } = await run(`./lua -e 'print(_VERSION, 6 * 7)'`);
report(stdout === 'Lua 5.4\t42\n', 'Lua built with the WASI clang runs');

await vm.stop();
process.exit(failures ? 1 : 0);
