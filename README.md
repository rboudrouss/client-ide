# client-ide

An IDE that runs any language entirely in the browser: a Linux in WebAssembly ([unkernel](https://github.com/pithings/unkernel)) runs unmodified aarch64 programs, and the programs that compute a lot are replaced one by one by native WebAssembly builds.

Such a build is a WASI program. The guest runs it like any other process, on its own files and pipes, but on the engine of the host instead of the emulated CPU.

Early prototype. The native programs so far are clang, lld and the OCaml 4.14 compilers. They come first in `PATH`, so that `make` or `dune build` use them without knowing, and produce the same files as Alpine's.

## Usage

Needs Node 26+, pnpm, cmake and ninja, and for the OCaml tools [emsdk](https://github.com/emscripten-core/emsdk) in `~/tools/emsdk` and an opam switch:

```sh
opam switch create client-ide --no-switch ocaml-base-compiler.4.14.4
opam pin add --switch=client-ide c_of_ocaml.0.2.0 git+https://github.com/rboudrouss/C_of_ocaml.git
opam pin add --switch=client-ide ocaml-emcc git+https://github.com/rboudrouss/ocaml-emcc.git
```

```sh
pnpm install
make         # build the programs (more than an hour for clang, needs several GB)
make test    # compare what they produce with what the emulated ones do
make bench   # compile the same files with both clangs in the guest
make bench-browser   # the same in headless Chromium, after make test or make bench
```

An untracked `config.mk` may set the variables at the top of the `Makefile` (`BUILD`, `JOBS`, `EXTRA_PATH`…).

## Layout

| Path | Contents |
| --- | --- |
| `vm/` | starts the guest |
| `posix/` | what WASI lacks (processes, file modes, working directory…), on the guest's own system calls: `posix.c` for wasi-sdk, `emscripten.c` for 64-bit programs built with emscripten |
| `deps/` | patches to unkernel and to the projects built for WASI. `deps/llvm/patches/0001-wasi.patch` is by Catherine, from [YoWASP](https://github.com/YoWASP/llvm-project), `*-alpine-*` are those of Alpine's own clang |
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

Whole builds on the same machine, compiling and linking:

| | Emulated | WASI |
| --- | --- | --- |
| `cc -O2 hello.c` | 0.80 | 0.15 |
| `make -j4` of Lua | 374 | 9.3 |
| `ocamlopt -c -S` of `camlinternalFormat` and `hashtbl`, from OCaml's standard library | 14.5 | 2.8 |
| `dune build` of `tests/ocaml/project` (dune itself is emulated) | 3.9 | 1.9 |

## OCaml

Alpine ships its compilers for arm64 as portable bytecode too. [c_of_ocaml](https://github.com/rboudrouss/C_of_ocaml) turns that bytecode into C, and emscripten the C into WebAssembly with a 64-bit memory, as the compiler of a 64-bit machine needs 63-bit integers.
