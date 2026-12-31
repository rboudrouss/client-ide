import { basename, dirname } from 'node:path';
import { nodeFs } from 'unkernel';
import { startVm } from './vm.mjs';

const [out, guest, tar] = process.argv.slice(2);
const PACKAGES = ['bash', 'clang22', 'lld22', 'curl', 'dune', 'font-dejavu', 'g++', 'gcompat', 'git', 'libdecor', 'libxcursor', 'libxi', 'libxinerama', 'libxkbcommon', 'libxrandr', 'libxrender', 'make', 'mesa-dri-gallium', 'mesa-egl', 'mesa-gl', 'mesa-gles', 'musl-dev', 'nix', 'nodejs', 'npm', 'ocaml', 'py3-pip', 'python3', 'python3-pyc', 'tzdata', 'wayland-libs-cursor', 'wayland-libs-egl', 'xkeyboard-config', 'xwayland', 'xwayland-satellite'];
const NEVER_TRIMMED = '2100-01-01';
const EXCLUDED = ['dev', 'mnt', 'proc', 'run', 'sys', 'tmp', 'var/cache/apk'];

const { vm, check } = await startVm({ out, packages: [...PACKAGES, 'tar'], memoryMiB: 4096 });
await vm.mount('/mnt/out', nodeFs(dirname(tar)));
await vm.mount('/mnt/guest', nodeFs(guest), { readOnly: true });
await check(`
  set -e
  go telemetry off
  go build std
  mkdir /tmp/warm
  cd /tmp/warm
  { echo 'package main'; go list std | grep -Ev '(^|/)(internal|vendor)(/|$)' | sed 's/.*/import _ "&"/'; echo 'func main() {}'; } > main.go
  go vet main.go
  gopls check main.go
  install -D -m 644 -t ~/.cache/matplotlib /opt/wasm/guest/fontlist-*.json
  find ~/.cache/go-build ~/.cache/gopls -type f -exec touch -d ${NEVER_TRIMMED} {} +
`);
await check(`
  set -e
  mkdir -p /tmp/root /home/user/project
  chown user:user /home/user/project
  mount --bind / /tmp/root
  mkdir -p /tmp/root/opt/wasm
  rm -f /tmp/root/etc/profile.d/wasm.sh
  cp -a /opt/wasm/bin /opt/wasm/lib /opt/wasm/sdk /opt/wasm/go /tmp/root/opt/wasm
  cp -a /opt/wasm/stubs/. /tmp/root/opt/wasm
  install -D /opt/wasm/guest/files /tmp/root/usr/lib/client-ide/files
  install -D /opt/wasm/guest/wlandr /tmp/root/usr/lib/client-ide/wlandr
  install -D /opt/wasm/guest/libgallium.so /tmp/root/usr/lib/client-ide/mesa/$(basename /usr/lib/libgallium-*.so)
  install -D /opt/wasm/guest/nil /tmp/root/usr/local/bin/nil
  install -D /opt/wasm/guest/proc-macro-host /tmp/root/usr/lib/client-ide/proc-macro-host
  cp -a /opt/wasm/guest/java /tmp/root/usr/lib/client-ide/java
  install -D -m 755 /mnt/guest/native-programs /tmp/root/etc/apk/commit_hooks.d/native-programs
  /etc/apk/commit_hooks.d/native-programs post-commit
  rm $(find /usr/bin /usr/libexec/gcc /usr/aarch64-alpine-linux-musl -name '*.emulated')
  install -D -m 755 /mnt/guest/apk /tmp/root/usr/local/bin/apk
  install -D -m 755 /mnt/guest/nix /tmp/root/usr/local/bin/nix
  for name in compile-extensions wasm-cc wasm-c++; do ln -s /opt/wasm/sdk/bin/$name /tmp/root/usr/local/bin/$name; done
  for name in nix-build nix-env nix-instantiate nix-shell; do ln -s nix /tmp/root/usr/local/bin/$name; done
  install -D -m 644 /mnt/guest/nix.conf /tmp/root/etc/nix/nix.conf
  rm -f /tmp/root/etc/profile.d/nix-*.sh
  install -d -o user -g user /tmp/root/nix /tmp/root/nix/store /tmp/root/nix/var /tmp/root/nix/var/nix
  install -D -m 644 /mnt/guest/profile.sh /tmp/root/etc/profile.d/zz-client-ide.sh
  cp /etc/apk/world /tmp/root/usr/lib/client-ide/world
  date -u +%Y%m%d%H%M%S > /tmp/root/usr/lib/kw-image
  install -D /opt/wasm/unkernel/kwwasi /tmp/root/opt/wasm/unkernel/kwwasi
  sh /mnt/guest/patch-pip.sh
  rm /usr/share/git-core/templates/hooks/*.sample
  /opt/wasm/guest/fc-cache -s
  sed -i 's/(awk /(busybox awk /' /tmp/root/usr/lib/kw/rc
  grep -q '(busybox awk ' /tmp/root/usr/lib/kw/rc
  for name in $(/opt/wasm/bin/busybox-wasm --list); do
    path=$(command -v $name)
    [ "$(readlink $path)" = /bin/busybox ] || continue
    ln -sf /opt/wasm/bin/busybox-wasm /tmp/root$path
  done
  ln -sf /opt/wasm/bin/git /tmp/root/usr/bin/git
  ln -sf /opt/wasm/bin/make /tmp/root/usr/bin/make
  ln -sf /opt/wasm/bin/curl /tmp/root/usr/bin/curl
  ln -sf /opt/wasm/bin/git-remote-https /tmp/root/usr/libexec/git-core/git-remote-https
  tar -C /tmp/root -cf /mnt/out/${basename(tar)} --sort=name --numeric-owner ${EXCLUDED.map((path) => `--exclude='./${path}/*'`).join(' ')} .
`, { user: 'root' });
await vm.stop();
process.exit(0);
