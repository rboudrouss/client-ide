import { nodeFs } from 'unkernel';
import { startVm } from './vm.mjs';

const [out] = process.argv.slice(2);
const PACKAGES = ['bash', 'clang22', 'lld22', 'dune', 'g++', 'git', 'make', 'musl-dev', 'ocaml', 'python3', 'python3-pyc'];
const EXCLUDED = ['dev', 'mnt', 'proc', 'run', 'sys', 'tmp', 'var/cache/apk'];

const { vm, check } = await startVm({ out, packages: [...PACKAGES, 'erofs-utils'], memoryMiB: 3072 });
await vm.mount('/mnt/out', nodeFs(out));
await check(`
  set -e
  mkdir -p /tmp/root /home/user/project
  chown user:user /home/user/project
  mount --bind / /tmp/root
  mkdir -p /tmp/root/opt/wasm
  cp -a /opt/wasm/bin /opt/wasm/lib /tmp/root/opt/wasm
  install -D /opt/wasm/unkernel/kwwasi /tmp/root/opt/wasm/unkernel/kwwasi
  mkfs.erofs -L kwroot -b 4096 ${EXCLUDED.map((path) => `--exclude-regex='^${path}/.*'`).join(' ')} /mnt/out/image.erofs /tmp/root
`, { user: 'root' });
await vm.stop();
process.exit(0);
