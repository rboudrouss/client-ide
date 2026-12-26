# client-ide

An IDE that runs any language entirely in the browser: a Linux in WebAssembly ([unkernel](https://github.com/pithings/unkernel)) runs unmodified aarch64 programs, and the programs that compute a lot are replaced one by one by native WebAssembly builds.

Such a build is a WASI program. The guest runs it like any other process, on its own files and pipes, but on the engine of the host instead of the emulated CPU.

Early prototype: there is no IDE yet. So far it builds clang and lld for WASI and compares clang with the emulated one of Alpine.

## Usage

Needs Node 26+, pnpm, cmake and ninja.

```sh
pnpm install
make         # build clang and lld (long, needs several GB)
make bench   # compile the same files with both clangs in the guest
```

An untracked `config.mk` may set the variables at the top of the `Makefile` (`BUILD`, `JOBS`, `EXTRA_PATH`…).

## Layout

| Path | Contents |
| --- | --- |
| `vm/` | starts the guest |
| `deps/` | patches to the projects built for WASI. `deps/llvm/patches/0001-wasi.patch` is by Catherine, from [YoWASP](https://github.com/YoWASP/llvm-project) |
| `bench/` | the benchmark |
