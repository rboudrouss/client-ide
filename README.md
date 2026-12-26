# client-ide

An IDE that runs any language entirely in the browser: a Linux in WebAssembly ([unkernel](https://github.com/pithings/unkernel)) runs unmodified aarch64 programs, and the programs that compute a lot are replaced one by one by native WebAssembly builds.

Such a build is a WASI program. The guest runs it like any other process, on its own files and pipes, but on the engine of the host instead of the emulated CPU.

Early prototype: VS Code's workbench ([monaco-vscode-api](https://github.com/CodinGame/monaco-vscode-api)) on a project shared with the guest, whose shells are the terminals. A language server starts when a file of its language is opened: clangd for C and C++, ocamllsp for OCaml. The native programs so far are clang, lld, clangd, the OCaml 4.14 compilers and ocamllsp. They come first in `PATH`, so that `make` or `dune build` use them without knowing, and produce the same files as Alpine's.

## Usage

Needs Node 26+, pnpm, cmake and ninja, and for the OCaml tools [emsdk](https://github.com/emscripten-core/emsdk) in `~/tools/emsdk` and an opam switch:

```sh
opam switch create client-ide --no-switch ocaml-base-compiler.4.14.4
opam pin add --switch=client-ide c_of_ocaml.0.2.0 git+https://github.com/rboudrouss/C_of_ocaml.git
opam pin add --switch=client-ide ocaml-emcc git+https://github.com/rboudrouss/ocaml-emcc.git
OPAMKEEPBUILDDIR=1 opam install --switch=client-ide --deps-only ocaml-lsp-server.1.21.0-4.14
```

```sh
pnpm install
make         # build the programs, the guest's image and the site (hours for clang and clangd, needs several GB)
make preview # the IDE at http://localhost:4173
make dev     # the same from the sources, reloaded at each change
make test    # compare what the programs produce with what the emulated ones do, and drive the IDE in Chromium
make bench   # compile the same files with both clangs in the guest
make bench-browser   # the same in headless Chromium, after make test or make bench
```

An untracked `config.mk` may set the variables at the top of the `Makefile` (`BUILD`, `JOBS`, `EXTRA_PATH`…).

## Layout

| Path | Contents |
| --- | --- |
| `web/` | the IDE: the workbench, its files (kept in IndexedDB) and its terminals |
| `vm/` | starts the guest in Node, and makes the image of the browser's with its packages and programs installed, which the page fetches by parts as they are read |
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

clangd, asked the same questions one after the other (`tests/clangd.mjs`):

| | Emulated | WASI |
| --- | --- | --- |
| Start | 0.25 | 0.68 |
| Errors of a first file in C | 1.04 | 0.43 |
| Errors of a first file with `<iostream>`, `<map>` and `<string>` | 23.2 | 1.71 |
| The same after an edit | 3.82 | 0.46 |
| Completion there, after an edit | 2.30 | 0.10 |

clangd is the only program built with threads (WASI's `wasi-threads`), which need a cross-origin isolated page. It comes without the checks of clang-tidy.

## OCaml

Alpine ships its compilers for arm64 as portable bytecode too. [c_of_ocaml](https://github.com/rboudrouss/C_of_ocaml) turns that bytecode into C, and emscripten the C into WebAssembly with a 64-bit memory, as the compiler of a 64-bit machine needs 63-bit integers.

ocamllsp is built from its sources in the same way, with libev replaced by `Unix.select` and its work threads by plain calls. It starts `dune ocaml-merlin` for the settings of the project, so a project has to be built once in a session, and it shows the errors of a `dune build --watch` running in a terminal. Its first diagnostics take 0.9 s with the start, a completion 0.04 s.

## Download size

Not worked on yet. What Chromium downloads in all, measured on 2026-12-26 with the files served as they are:

| | MB |
| --- | --- |
| Opening the page | 22 |
| and a first `make` in C | 182 |
| and a C file, which starts clangd | 223 |
| and a first `dune build` | 271 |
| and an OCaml file, which starts ocamllsp | 285 |

A reload downloads it again. Ideas, for later:

- compress: with zstd, clang and lld go from 141 to 28 MB, clangd from 45 to 8, ocamllsp from 12 to 2, the whole image from 975 to 320;
- keep the parts of the image already read in the browser;
- split the image by language, fetched when it is needed.
