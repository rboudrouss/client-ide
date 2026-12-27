import { createKernel } from 'unkernel/web';
import { serveWasiPrograms } from 'client-ide-wasi';
import { PROJECT } from './environment.js';
import { createHttpNetwork } from './network/backend.js';
import { answerFromBrowser } from './network/fetch.js';
import { TRUST } from './network/trust.js';

const DISK = { kind: 'data', template: 'bundled', name: 'client-ide', size: 32 * 2 ** 30 };
const DISK_LOCK = 'client-ide-disk';

const PREPARE = `
  cp /opt/wasm/unkernel/kwwasi /usr/lib/kw/kwwasi
  ln -sf /usr/bin/node /usr/lib/client-ide/node
  ${TRUST}
`;

const ownDisk = () => new Promise((resolve) => {
  navigator.locks.request(DISK_LOCK, { ifAvailable: true }, (lock) => {
    resolve(Boolean(lock));
    return lock ? new Promise(() => {}) : undefined;
  });
});

export async function startGuest(project) {
  const [persistent, network] = await Promise.all([ownDisk(), createHttpNetwork(answerFromBrowser, { log: (error) => console.warn(error.message) })]);
  const vm = await createKernel({
    distro: new URL('/files/image.erofs', location).href,
    disks: [{ ...DISK, mode: persistent ? 'persistent' : 'snapshot' }],
    net: network.backend,
    memoryMiB: 2048,
  });
  serveWasiPrograms(vm.vsock, { log: console.error });
  const { exitCode, stderr } = await vm.exec('sh', ['-c', PREPARE], { user: 'root', input: network.certificate });
  if (exitCode !== 0) throw new Error(stderr);
  await vm.mount(PROJECT, project);
  addEventListener('visibilitychange', () => document.hidden && vm.exec('sync').catch(() => {}));
  return Object.assign(vm, { persistent });
}
