import { startVm } from '../vm/vm.mjs';

const [out, programs] = process.argv.slice(2);
const { vm, run } = await startVm({ out, mounts: { '/mnt/tests': programs } });
let failed = false;
for (const program of ['posix', 'posix-threads']) {
  const { stdout, stderr, exitCode } = await run(`mkdir ${program} && cd ${program} && /mnt/tests/${program}`);
  process.stdout.write(`${program}\n${stdout}${stderr}`);
  failed ||= exitCode !== 0;
}
await vm.stop();
process.exit(failed ? 1 : 0);
