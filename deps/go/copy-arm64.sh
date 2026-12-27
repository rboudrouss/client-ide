#!/bin/bash
# The guest's system calls have arm64's numbers and structures.
set -eu
cd "$1"

copy() {
  for file; do
    sed '/^\/\/go:build/s/arm64/wasm/' "$file" > "${file/_arm64/_wasm}"
  done
}

copy src/syscall/{syscall,zerrors,zsyscall,zsysnum,ztypes}_linux_arm64.go src/internal/runtime/syscall/linux/defs_linux_arm64.go
sed -i '/^func mmap(/,/^}/d; /^func munmap(/,/^}/d' src/syscall/zsyscall_linux_wasm.go
