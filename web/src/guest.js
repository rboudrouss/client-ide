import { createKernel } from 'unkernel/web';
import { serveWasiPrograms } from 'client-ide-wasi';

export const PROJECT = '/home/user/project';
export const ENVIRONMENT = {
  PATH: '/opt/wasm/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
  DUNE_JOBS: String(navigator.hardwareConcurrency),
  GOFLAGS: `-p=${navigator.hardwareConcurrency}`,
};

export async function startGuest(project) {
  const vm = await createKernel({ distro: new URL('/files/image.erofs', location).href, memoryMiB: 2048 });
  serveWasiPrograms(vm.vsock, { log: console.error });
  const { exitCode, stderr } = await vm.exec('cp', ['/opt/wasm/unkernel/kwwasi', '/usr/lib/kw/kwwasi'], { user: 'root' });
  if (exitCode !== 0) throw new Error(stderr);
  await vm.mount(PROJECT, project);
  return vm;
}
