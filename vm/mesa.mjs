import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { nodeFs } from 'unkernel';
import { startVm } from './vm.mjs';

const [out, source, work, library] = process.argv.slice(2);
const PACKAGES = ['bison', 'clang22', 'elfutils-dev', 'expat-dev', 'flex', 'g++', 'libdrm-dev', 'libx11-dev', 'libxcb-dev', 'libxext-dev', 'libxfixes-dev', 'libxrandr-dev',
  'libxshmfence-dev', 'libxxf86vm-dev', 'lld22', 'mesa', 'meson', 'musl-dev', 'pkgconf', 'py3-mako', 'py3-packaging', 'py3-yaml', 'samurai', 'wayland-dev', 'wayland-protocols', 'zlib-dev', 'zstd-dev'];
const OPTIONS = {
  buildtype: 'release',
  b_ndebug: 'true',
  'gallium-drivers': 'virgl',
  'vulkan-drivers': '',
  platforms: 'x11,wayland',
  llvm: 'disabled',
  gbm: 'enabled',
  glx: 'dri',
  opengl: 'true',
  gles1: 'enabled',
  gles2: 'enabled',
  egl: 'enabled',
  zstd: 'enabled',
  'gallium-va': 'disabled',
  'video-codecs': '',
};

const { vm, check } = await startVm({ out, packages: PACKAGES, memoryMiB: 4096, cpus: 3 });
await vm.mount('/mnt/source', nodeFs(source), { readOnly: true });
await vm.mount('/mnt/work', nodeFs(work));
const { ms } = await check(`
  set -e
  name=$(basename /usr/lib/libgallium-*.so)
  cp -r /mnt/source /tmp/mesa
  cd /tmp/mesa
  export CC=clang CXX=clang++
  meson setup build ${Object.entries(OPTIONS).map(([name, value]) => `-D${name}=${value}`).join(' ')} > /mnt/work/setup.log 2>&1
  ninja -C build src/gallium/targets/dri/$name > /mnt/work/build.log 2>&1
  strip -o /mnt/work/libgallium.so build/src/gallium/targets/dri/$name
`);
copyFileSync(join(work, 'libgallium.so'), library);
console.log(`Mesa in ${(ms / 1000).toFixed(0)} s`);
await vm.stop();
process.exit(0);
