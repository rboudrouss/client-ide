import { MemoryFs, createKernel } from '/unkernel/web.mjs';
import { serveWasiPrograms } from '/host/wasi.mjs';

const RUNS = 3;
const RESOURCES = '-Qn -resource-dir /usr/lib/llvm22/lib/clang/22';
const CASES = [
  { name: 'hello.c -O2', driver: 'clang', flags: '-O2', source: '/mnt/bench/hello.c' },
  { name: 'lvm.c (Lua) -O2', driver: 'clang', flags: '-O2', source: '/mnt/lua/lvm.c' },
  { name: 'hello.cpp -O2', driver: 'clang++', flags: '-O2', source: '/mnt/bench/hello.cpp' },
  { name: 'sqlite3.c -O0', driver: 'clang', flags: '-O0', source: '/mnt/sqlite/sqlite3.c', emulatedRuns: 1 },
];

async function loadDirectory(url) {
  const files = await (await fetch(`${url}/`)).json();
  const fs = new MemoryFs();
  for (const { name, mode } of files) {
    fs.writeFile(name, new Uint8Array(await (await fetch(`${url}/${name}`)).arrayBuffer()), { mode });
  }
  return fs;
}

async function measure(vm, command, runs) {
  const times = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    const { exitCode, stderr } = await vm.exec('sh', ['-c', command]);
    if (exitCode !== 0) throw new Error(`${command}: ${exitCode}\n${stderr}`);
    times.push(((performance.now() - start) / 1000).toFixed(2));
  }
  return times.join(' ');
}

window.bench = async () => {
  const start = performance.now();
  const vm = await createKernel({ distro: '/distro/alpine.erofs', memoryMiB: 1536 });
  const boot = Math.round(performance.now() - start);
  const wasi = serveWasiPrograms(vm.vsock, { log: console.error });
  for (const [path, url] of [['/opt/wasm/bin', '/opt-bin'], ['/opt/wasm/unkernel', '/opt-unkernel'], ['/mnt/apk-cache', '/apk-cache'], ['/mnt/bench', '/bench'], ['/mnt/lua', '/lua'], ['/mnt/sqlite', '/sqlite']]) {
    await vm.mount(path, await loadDirectory(url));
  }
  await measure(vm, 'sudo sh -c "rm /usr/lib/kw/kwwasi && cp /opt/wasm/unkernel/kwwasi /usr/lib/kw/kwwasi"', 1);
  await measure(vm, 'sudo apk add --no-network --cache-dir /mnt/apk-cache clang22 lld22 musl-dev g++', 1);
  console.log(JSON.stringify({ boot, isolated: crossOriginIsolated, sharedChannel: wasi.shared, agent: navigator.userAgent }));

  for (const { name, driver, flags, source, emulatedRuns = RUNS } of CASES) {
    const options = `${RESOURCES} ${flags} -c ${source}`;
    const wasm = await measure(vm, `/opt/wasm/bin/${driver} ${options} -o wasm.o`, RUNS + 1);
    const emulated = await measure(vm, `/usr/bin/${driver}-22 ${options} -o emulated.o`, emulatedRuns);
    const same = (await vm.exec('cmp', ['wasm.o', 'emulated.o'])).exitCode === 0;
    console.log(JSON.stringify({ case: name, 'emulated (s)': emulated, 'wasm (s)': wasm, 'same object': same }));
  }
  await vm.stop();
};
