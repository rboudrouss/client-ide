import { createKernel } from 'unkernel/web';
import { serveWasiPrograms } from 'client-ide-wasi';
import { PROJECT } from './projects/current.js';
import { createHttpNetwork } from './network/backend.js';
import { answerFromBrowser } from './network/fetch.js';
import { DELIVERED, deliveredFiles } from './machine/delivered.js';
import { deleteDatabase } from './storage.js';
import updatePackages from './machine/update-packages.sh?raw';
import { TRUST } from './network/trust.js';

const DISK = { kind: 'data', template: 'bundled', name: 'client-ide', size: 32 * 2 ** 30 };
const DISK_LOCK = 'client-ide-disk';

const PREPARE = `
  (${updatePackages})
  cp /opt/wasm/unkernel/kwwasi /usr/lib/kw/kwwasi
  ln -sf /usr/bin/node /usr/lib/client-ide/node
  ln -sf ${DELIVERED}/programs/node /opt/wasm/bin/node
  mkdir -p ${DELIVERED}
  ${TRUST}
`;

const RESET = 'client-ide.reset';
export const resetAtNextStart = () => localStorage.setItem(RESET, 'yes');

async function resetIfAsked() {
  if (!localStorage.getItem(RESET)) return;
  const databases = await indexedDB.databases();
  await Promise.all(databases.filter(({ name }) => name.startsWith(`kwdisk:${DISK.name}-`)).map(({ name }) => deleteDatabase(name)));
  localStorage.removeItem(RESET);
}

const ownDisk = () => new Promise((resolve) => {
  navigator.locks.request(DISK_LOCK, { ifAvailable: true }, (lock) => {
    resolve(Boolean(lock));
    return lock ? new Promise(() => {}) : undefined;
  });
});

export async function startGuest(project) {
  const [persistent, network, delivered] = await Promise.all([ownDisk(), createHttpNetwork(answerFromBrowser, { log: (error) => console.warn(error.message) }), deliveredFiles()]);
  if (persistent) await resetIfAsked();
  const { promise: diskFailed, resolve: failDisk } = Promise.withResolvers();
  const vm = await createKernel({
    onDiskError: (_, error) => failDisk(error),
    distro: new URL('/files/image.erofs', location).href,
    disks: [{ ...DISK, mode: persistent ? 'persistent' : 'snapshot' }],
    net: network.backend,
    memoryMiB: 2048,
  });
  serveWasiPrograms(vm.vsock, { log: console.error });
  const { exitCode, stderr } = await vm.exec('sh', ['-c', PREPARE, 'prepare', '/run/kw-lower/kw/distro', '/data/client-ide', '/data/distros/alpine/history'], { user: 'root', input: network.certificate });
  if (exitCode !== 0) throw new Error(stderr);
  await Promise.all([vm.mount(PROJECT, project), vm.mount(DELIVERED, delivered, { readOnly: true })]);
  addEventListener('visibilitychange', () => document.hidden && vm.exec('sync').catch(() => {}));
  return Object.assign(vm, { persistent, diskFailed });
}
