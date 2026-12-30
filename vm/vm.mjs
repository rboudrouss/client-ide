import { mkdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TRUST } from '../web/src/network/trust.js';

const ALLOWED_HOSTS = new Set(['dl-cdn.alpinelinux.org']);
const TOOLS = '/opt/wasm';
export const builtUnkernel = (out) => import(pathToFileURL(join(out, 'unkernel/package/dist/node.mjs')));
export const PROGRAM_IMPORTS = {
  'client-ide': new URL('../web/src/machine/dynamic-linker.js', import.meta.url),
  'client-ide.functions': new URL('../web/src/machine/foreign-functions.js', import.meta.url),
};
const PATH = `${TOOLS}/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`;
const ENVIRONMENT = { PATH, DUNE_JOBS: String(availableParallelism()), GOFLAGS: `-p=${availableParallelism()}` };

export async function startVm({ out, files, apkCache = join(out, '../apk-cache'), mounts = {}, packages = [], certificate, ...options }) {
  mkdirSync(apkCache, { recursive: true });
  const { createKernel, directBackend, fetchDistro, nodeFs, policyBackend } = await builtUnkernel(out);
  const { laneSetup, serveWasiPrograms } = await import(pathToFileURL(join(out, 'unkernel/node/wasi.mjs')));
  const vm = await createKernel({
    distro: await fetchDistro('alpine'),
    net: policyBackend(directBackend(), ({ transport, name, port }) =>
      transport === 'udp' ? port === 53 : ALLOWED_HOSTS.has(name)),
    memoryMiB: 2048,
    cpus: 2,
    shm: true,
    ...options,
  });
  const wasi = serveWasiPrograms(vm.vsock, { log: console.error, shm: vm.shm, imports: PROGRAM_IMPORTS, files });
  await vm.mount('/mnt/apk-cache', nodeFs(apkCache));
  await vm.mount(TOOLS, nodeFs(out), { readOnly: true });
  for (const [path, dir] of Object.entries(mounts)) await vm.mount(path, nodeFs(dir), { readOnly: true });

  const run = async (command, { env, ...spawnOptions } = {}) => {
    const start = performance.now();
    const result = await vm.exec('sh', ['-c', command], { ...spawnOptions, env: { ...ENVIRONMENT, ...env } });
    return { ...result, ms: performance.now() - start };
  };
  const check = async (command, spawnOptions) => {
    const result = await run(command, spawnOptions);
    if (result.exitCode !== 0) throw new Error(`${command}: exit ${result.exitCode}\n${result.stdout}${result.stderr}`);
    return result;
  };
  await check(`sed -n 's|/main$|/community|p' /etc/apk/repositories > /tmp/community && cat /tmp/community >> /etc/apk/repositories`, { user: 'root' });
  await check(`${laneSetup} && rm /usr/lib/kw/kwwasi && cp ${TOOLS}/unkernel/kwwasi /usr/lib/kw/kwwasi && echo 'export PATH=${PATH}' > /etc/profile.d/wasm.sh`, { user: 'root' });
  if (certificate) await check(TRUST, { user: 'root', input: certificate });
  if (packages.length) await check(`sudo apk add --cache-dir /mnt/apk-cache ${packages.join(' ')}`);
  return { vm, wasi, run, check };
}
