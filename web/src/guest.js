import { createKernel } from 'unkernel/web';
import { serveWasiPrograms } from 'client-ide-wasi';
import { PROJECT } from './projects/current.js';
import { builtInExtensionFiles } from './extensions/built-in.js';
import { BUILT_IN_EXTENSIONS } from './extensions/paths.js';
import { createHttpNetwork } from './network/backend.js';
import { answerFromBrowser } from './network/fetch.js';
import updatePackages from './machine/update-packages.sh?raw';
import { TRUST } from './network/trust.js';

const DISK = { kind: 'data', template: 'bundled', name: 'client-ide', size: 32 * 2 ** 30 };
const DISK_LOCK = 'client-ide-disk';

const PREPARE = `
  (${updatePackages})
  cp /opt/wasm/unkernel/kwwasi /usr/lib/kw/kwwasi
  ln -sf /usr/bin/node /usr/lib/client-ide/node
  mkdir -p /usr/lib/client-ide/extensions
  ${TRUST}
`;

const ownDisk = () => new Promise((resolve) => {
  navigator.locks.request(DISK_LOCK, { ifAvailable: true }, (lock) => {
    resolve(Boolean(lock));
    return lock ? new Promise(() => {}) : undefined;
  });
});

export async function startGuest(project) {
  const [persistent, network, extensions] = await Promise.all([ownDisk(), createHttpNetwork(answerFromBrowser, { log: (error) => console.warn(error.message) }), builtInExtensionFiles()]);
  const vm = await createKernel({
    distro: new URL('/files/image.erofs', location).href,
    disks: [{ ...DISK, mode: persistent ? 'persistent' : 'snapshot' }],
    net: network.backend,
    memoryMiB: 2048,
  });
  serveWasiPrograms(vm.vsock, { log: console.error });
  const { exitCode, stderr } = await vm.exec('sh', ['-c', PREPARE, 'prepare', '/run/kw-lower/kw/distro', '/data/client-ide', '/data/distros/alpine/history'], { user: 'root', input: network.certificate });
  if (exitCode !== 0) throw new Error(stderr);
  await Promise.all([vm.mount(PROJECT, project), vm.mount(BUILT_IN_EXTENSIONS, extensions, { readOnly: true })]);
  addEventListener('visibilitychange', () => document.hidden && vm.exec('sync').catch(() => {}));
  return Object.assign(vm, { persistent });
}
