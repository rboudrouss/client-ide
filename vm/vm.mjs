import { mkdirSync } from 'node:fs';
import { createKernel, directBackend, fetchDistro, nodeFs, policyBackend, serveWasiPrograms } from 'unkernel';

const ALLOWED_HOSTS = new Set(['dl-cdn.alpinelinux.org']);

export async function startVm({ apkCache, mounts = {}, packages = [], ...options }) {
  mkdirSync(apkCache, { recursive: true });
  const vm = await createKernel({
    distro: await fetchDistro('alpine'),
    net: policyBackend(directBackend(), ({ transport, name, port }) =>
      transport === 'udp' ? port === 53 : ALLOWED_HOSTS.has(name)),
    memoryMiB: 2048,
    ...options,
  });
  const wasi = serveWasiPrograms(vm.vsock, { log: console.error });
  await vm.mount('/mnt/apk-cache', nodeFs(apkCache));
  for (const [path, dir] of Object.entries(mounts)) await vm.mount(path, nodeFs(dir), { readOnly: true });

  const run = async (command) => {
    const start = performance.now();
    const result = await vm.exec('sh', ['-c', command]);
    return { ...result, ms: performance.now() - start };
  };
  const check = async (command) => {
    const result = await run(command);
    if (result.exitCode !== 0) throw new Error(`${command}: exit ${result.exitCode}\n${result.stdout}${result.stderr}`);
    return result;
  };
  if (packages.length) await check(`sudo apk add --cache-dir /mnt/apk-cache ${packages.join(' ')}`);
  return { vm, wasi, run, check };
}
