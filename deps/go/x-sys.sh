#!/bin/bash
# Makes a copy of golang.org/x/sys compile for linux/wasm.
set -eu
files=$(realpath "$(dirname "$0")/x-sys")
cd "$1/unix"

for file in {syscall,zerrors,zptrace,zsyscall,zsysnum,ztypes}_linux_arm64.go; do
  sed '/^\/\/go:build/s/arm64/wasm/' "$file" > "${file/_arm64/_wasm}"
done
cp "$files"/* .
sed -i '/^\/\/go:build/{/wasm/!s/$/ \&\& !wasm/}' syscall_linux_gc.go
sed -i '/^\/\/go:build/{/wasm/!s/$/ || wasm/}' endian_little.go
sed -i '/^\/\/go:build/{/wasm/!s/arm64/arm64 || wasm/}' zptrace_armnn_linux.go
if [ -d ../cpu ]; then sed -i '/^\/\/go:build/{/wasm/!s/!arm64/!arm64 \&\& !wasm/}' ../cpu/cpu_linux.go; fi
