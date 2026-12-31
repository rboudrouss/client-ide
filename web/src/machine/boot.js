import { clearMovedDataDisk, createKernel, dataDiskInfo, migrateDataDisk, resetDataDisk } from 'unkernel/web';
import { laneSetup, serveWasiPrograms } from 'client-ide-wasi';
import { createHttpNetwork } from '../network/backend.js';
import { readingAhead } from '../network/read-ahead.js';
import { TRUST } from '../network/trust.js';
import { Nix } from './nix/nix.js';
import { forgetSources } from './nix/sources.js';
import { DELIVERED, mountDelivered } from './delivered.js';
import { compile } from './programs.js';
import { prepareScreens } from './screen.js';
import runnerAddress from 'client-ide-guest/kwwasi?url';
import updatePackages from './update-packages.sh?raw';

const PROGRAM_IMPORTS = {
  'client-ide': new URL('./dynamic-linker.js', import.meta.url).href,
  'client-ide.functions': new URL('./foreign-functions.js', import.meta.url).href,
};
const DISK_NAME = 'client-ide';
const DISK_SIZE = 32 * 2 ** 30;
const MOST_CPUS = 4;
const MOST_MODULES = 64;
const WAITING_FOR_THE_DISK = { background: 40, most: 60 };
const SYSTEM_FILES_IN_MEMORY = Math.min(navigator.deviceMemory ?? 8, 8) << 26;

const prepare = (vm) => `
  export PATH=/usr/sbin:/usr/bin:/sbin:/bin
  sysctl -q -w vm.dirty_background_ratio=${WAITING_FOR_THE_DISK.background} vm.dirty_ratio=${WAITING_FOR_THE_DISK.most}
  (${updatePackages})
  dd of=/usr/lib/kw/kwwasi.new bs=$4 count=1 iflag=fullblock status=none
  chmod 755 /usr/lib/kw/kwwasi.new
  mv /usr/lib/kw/kwwasi.new /usr/lib/kw/kwwasi
  ln -sf /usr/bin/node /usr/lib/client-ide/node
  ln -sf ${DELIVERED}/programs/node /opt/wasm/bin/node
  mkdir -p ${DELIVERED}
  ${laneSetup}
  ${prepareScreens({ hasGpu: Boolean(vm.gl?.gpu) })}
  ${TRUST}
`;

const download = async (address) => (await fetch(address)).bytes();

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

export async function bootMachine({ isReset, announce, sound, files }) {
  if (isReset) await forgetSources();
  const machine = Promise.withResolvers();
  const nix = new Nix(machine.promise);
  const runner = download(runnerAddress);
  const [backend, network] = await Promise.all([chooseBackend(isReset, announce), createHttpNetwork(readingAhead(nix.answer), { log: (error) => console.warn(error.message) })]);
  let programs;
  const vm = await createKernel({
    poll: () => programs?.poll(),
    onDiskError: () => announce('diskFailed'),
    distro: new URL('/files/image.erofs', self.location.origin).href,
    disks: [{ kind: 'data', template: 'bundled', name: DISK_NAME, size: DISK_SIZE, mode: 'persistent', backend }],
    net: network.backend,
    shm: true,
    gl: true,
    gpu: true,
    sound,
    memoryMiB: 2048,
    cpus: Math.max(1, Math.min(MOST_CPUS, navigator.hardwareConcurrency >> 1)),
  });
  programs = serveWasiPrograms(vm.vsock, { log: console.error, compile, files, imports: PROGRAM_IMPORTS, shm: vm.shm, moduleCache: { count: MOST_MODULES }, keep: SYSTEM_FILES_IN_MEMORY });
  const program = await runner;
  const input = new Blob([program, network.certificate]);
  const { exitCode, stderr } = await vm.exec('sh', ['-c', prepare(vm), 'prepare', '/run/kw-lower/kw/distro', '/data/client-ide', '/data/distros/alpine/history', String(program.length)], { user: 'root', input: await input.bytes() });
  if (exitCode !== 0) throw new Error(stderr);
  await mountDelivered(vm, () => announce('otherVersion'));
  machine.resolve(vm);
  return vm;
}
