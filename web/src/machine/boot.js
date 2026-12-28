import { clearMovedDataDisk, createKernel, dataDiskInfo, migrateDataDisk, resetDataDisk } from 'unkernel/web';
import { serveWasiPrograms } from 'client-ide-wasi';
import { createHttpNetwork } from '../network/backend.js';
import { answerFromBrowser } from '../network/fetch.js';
import { TRUST } from '../network/trust.js';
import { DELIVERED, mountDelivered } from './delivered.js';
import { compile } from './programs.js';
import updatePackages from './update-packages.sh?raw';

const DISK_NAME = 'client-ide';
const DISK_SIZE = 32 * 2 ** 30;
const MOST_CPUS = 4;
const MOST_MODULES = 64;

const PREPARE = `
  (${updatePackages})
  cp /opt/wasm/unkernel/kwwasi /usr/lib/kw/kwwasi
  ln -sf /usr/bin/node /usr/lib/client-ide/node
  ln -sf ${DELIVERED}/programs/node /opt/wasm/bin/node
  mkdir -p ${DELIVERED}
  ${TRUST}
`;

async function chooseBackend(isReset, announce) {
  const [inFiles, inDatabase] = ['opfs', 'idb'].map((backend) => ({ name: DISK_NAME, backend }));
  if (isReset) await Promise.all([inFiles, inDatabase].map((disk) => resetDataDisk(disk)));
  const { complete, fenced } = await dataDiskInfo(inDatabase);
  if (!complete || fenced) return 'opfs';
  try {
    await migrateDataDisk({ name: DISK_NAME, onProgress: ({ done, total }) => announce('moving', { done, total }) });
    clearMovedDataDisk({ name: DISK_NAME }).catch(console.warn);
    return 'opfs';
  } catch (error) {
    console.warn(`The disk stays in IndexedDB: ${error.message}`);
    return 'idb';
  }
}

export async function bootMachine({ isReset, announce }) {
  const [backend, network] = await Promise.all([chooseBackend(isReset, announce), createHttpNetwork(answerFromBrowser, { log: (error) => console.warn(error.message) })]);
  const vm = await createKernel({
    onDiskError: () => announce('diskFailed'),
    distro: new URL('/files/image.erofs', self.location.origin).href,
    disks: [{ kind: 'data', template: 'bundled', name: DISK_NAME, size: DISK_SIZE, mode: 'persistent', backend }],
    net: network.backend,
    memoryMiB: 2048,
    cpus: Math.max(1, Math.min(MOST_CPUS, navigator.hardwareConcurrency >> 1)),
  });
  serveWasiPrograms(vm.vsock, { log: console.error, compile, moduleCache: { count: MOST_MODULES } });
  const { exitCode, stderr } = await vm.exec('sh', ['-c', PREPARE, 'prepare', '/run/kw-lower/kw/distro', '/data/client-ide', '/data/distros/alpine/history'], { user: 'root', input: network.certificate });
  if (exitCode !== 0) throw new Error(stderr);
  await mountDelivered(vm, () => announce('otherVersion'));
  return vm;
}
