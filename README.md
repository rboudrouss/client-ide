# client-ide

An IDE that runs any language entirely in the browser: a Linux in WebAssembly ([unkernel](https://github.com/pithings/unkernel)) runs unmodified aarch64 programs, and the programs that compute a lot are replaced one by one by native WebAssembly builds.

Such a build is a WASI program. The guest runs it like any other process, on its own files and pipes, but on the engine of the host instead of the emulated CPU.

Early prototype: there is no IDE yet. So far it builds clang and lld for WASI and compares clang with the emulated one of Alpine.

## Usage

Needs Node 26+, pnpm, cmake and ninja.

```sh
pnpm install
make         # build clang and lld (long, needs several GB)
make test    # check that both clangs produce the same objects
make bench   # compile the same files with both clangs in the guest
make bench-browser   # the same in headless Chromium, after make test or make bench
```

An untracked `config.mk` may set the variables at the top of the `Makefile` (`BUILD`, `JOBS`, `EXTRA_PATH`…).

## Layout

| Path | Contents |
| --- | --- |
| `vm/` | starts the guest |
| `deps/` | patches to the projects built for WASI. `deps/llvm/patches/0001-wasi.patch` is by Catherine, from [YoWASP](https://github.com/YoWASP/llvm-project), `*-alpine-*` are those of Alpine's own clang |
| `tests/` | the tests |
| `bench/` | the benchmark |

## Results

`make bench` on an i5-4670K under Node 26, in seconds (median, or first run in a new guest):

| | Emulated | WASI, first run | WASI |
| --- | --- | --- | --- |
| `hello.c -O2` | 0.52 | 1.30 | 0.05 |
| `lvm.c` of Lua, `-O2` | 27.1 | 3.56 | 1.10 |
| C++ with `<iostream>`, `-O0` | 29.9 | 2.97 | 1.05 |
| C++ with `<iostream>`, `-O2` | 35.1 | 4.00 | 1.19 |
| `sqlite3.c -O0` | 155 | 6.31 | 3.91 |
| `sqlite3.c -O2` | 1178 | 38.4 | 32.3 |

`make bench-browser` gives the same times in Chromium 156.
