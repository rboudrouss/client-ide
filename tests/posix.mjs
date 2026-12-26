import { startVm } from '../vm/vm.mjs';

const [out, programs] = process.argv.slice(2);
const { vm, run } = await startVm({ out, mounts: { '/mnt/tests': programs } });
const { stdout, stderr, exitCode } = await run('mkdir work && cd work && /mnt/tests/posix');
process.stdout.write(stdout + stderr);
await vm.stop();
process.exit(exitCode);
