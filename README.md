# client-ide

An IDE that runs any language entirely in the browser: a Linux in WebAssembly ([unkernel](https://github.com/pithings/unkernel)) runs unmodified aarch64 programs, and the programs that compute a lot are replaced one by one by native WebAssembly builds.

Such a build is a WASI program. The guest runs it like any other process, on its own files and pipes, but on the engine of the host instead of the emulated CPU.

Early prototype, at [ide.rboud.com](https://ide.rboud.com): VS Code's workbench ([monaco-vscode-api](https://github.com/CodinGame/monaco-vscode-api)) on a project shared with the guest, whose shells are the terminals. A language server starts when a file of its language is opened: clangd for C and C++, ocamllsp for OCaml, gopls for Go, nil for Nix, and basedpyright, which runs in the page itself, for Python. The native programs come first in `PATH`, so that `make` or a script use them without knowing. So far:

| Language | Programs |
| --- | --- |
| C, C++ | clang, lld, clangd (LLVM 22), GCC 15 with binutils, CMake 4 with ninja (samurai) |
| Fortran | gfortran 15 |
| OCaml | the 4.14 compilers, dune, ocamlformat, ocamllsp |
| Python | CPython 3.14 with its standard library |
| Go | the whole toolchain 1.26, gopls, and the programs it compiles |
| The system | `git`, `make`, `apk`, and `grep`, `sed`, `awk`, `sort`, `find`, `tar`, `gzip`, `sha256sum`, `rm` and 42 others of busybox |

The compilers produce the same files as Alpine's, and `git` and the commands of busybox the same output.

## What it does

- **Running.** The button at the top of a file runs it in the terminal, after installing its language if needed: the project of Cargo, dune or Go it belongs to, its rule of the `Makefile`, or the file alone, linked with the libraries it includes. An application of FastAPI, Flask, Django, Streamlit or Laravel is served, and starts again when it changes; a file of tests goes to pytest or unittest.
- **Languages.** `apk add` installs any package of Alpine, which runs emulated. *Languages: Add a Language...*, or the welcome page, installs the tools of one of 48 languages with its extension, and creates an example; `?language=Rust` does it in a new project. An extension brings the tools of its language with it. Rocq needs no tool: the server of its extension, coq-lsp, is already WebAssembly.
- **Web applications.** *Languages: Add a Web Application...*, the welcome page or `/?language=react` creates an example with Django, Express, FastAPI, Flask, Laravel, Rails, React, Sinatra, Slim, Svelte, Three.js or Vue. The Run button of a file installs what its `package.json` needs and starts the project.
- **Graphical programs.** A program that opens a window shows it in a tab of the IDE, with keyboard, mouse, clipboard and sound: Qt, GTK, SDL, raylib, Pygame, LÖVE and others through Wayland, Tkinter, Swing and the other X11 programs through Xwayland. The page is the compositor ([wland](https://github.com/pithings/wland)), and OpenGL runs on WebGL. *Languages: Add a Graphical Toolkit...*, or `?language=Raylib`, installs one with an example.
- **Nix.** A project with a `flake.nix` proposes its development shell. Once loaded, the terminals, the tasks, the language servers and the extensions use its programs and variables, at each opening too, and the status bar tells when the flake has changed since. The *Flake* view of the explorer updates its inputs, and builds and runs its outputs. `nix` is Alpine's, and takes the aarch64 binaries of `cache.nixos.org` as they are. The page downloads and hashes nixpkgs in its place, and mounts it read-only instead of unpacking it: a first `nix flake lock` takes 20 seconds instead of 7 minutes. It shows it `cache.nixos.org` as a directory too, `/run/cache.nixos.org`, whose files it downloads and decompresses as they are read. Nix still checks their signatures and hashes. The 200 MB of a Python and its dependencies come in 13 seconds instead of 37 when they are compressed with xz, in 10 instead of 13 with zstd.
- **Extensions** come from [Open VSX](https://open-vsx.org). Those written for the desktop run too: Node's modules are implemented over the guest, where they find their files and start their servers. What only exists for Linux, as `ms-python.python`, `golang.go` or `redhat.java` need, runs in the guest.
- **Web pages.** The *Run* button of an HTML or SVG file shows it beside its source, from the files of the project and without a server. It reloads when a file it uses changes.
- **Tests.** The tests of JavaScript, Python, Go, PHP, Ruby and Rust are in the Testing view and in the margin of the editor, found without running anything. Those of JavaScript run with the `vitest`, `jest` or `mocha` of the project, or with `node:test`, those of Python with `pytest` or `unittest`, and those of PHP with PHPUnit. What is not installed is proposed.
- **Notebooks.** `.ipynb` files run in the native Python, without Jupyter: a kernel of 600 lines, `web/src/notebook/kernel.py`, that the page starts when a notebook opens. It has what notebooks use of IPython: rich output, Matplotlib's figures in place, `await`, `!commands`, the usual magics, `input()`, and completion from the live variables. A cell that lacks a module offers to install it, then runs again. A notebook uses the `.venv` of its directory. The question of VS Code on trust only comes for notebooks which contain active content.
- **Debugging.** F5 on a C, C++, Rust or Zig file compiles it and starts gdb, without any configuration. So does F5 on a Ruby file, or on one of Rails or RSpec, with the `debug` gem, and on a PHP file with Xdebug and `xdebug.php-debug`. Python is debugged with `ms-python.python`, and Go with `golang.go`, whose delve is installed at the first use. JavaScript uses `ms-vscode.js-debug`, with Alpine's Node. The other adapters of extensions start in the guest.
- **Node.** `node` and `npm` run in workers of the browser, on the files of the guest. A native package which also exists in WebAssembly, like Rolldown, Rollup, Lightning CSS and Tailwind's, is replaced by it: Vite starts in 2.3 s instead of 12, and builds a small React project in 3.7 s instead of 29. `CLIENT_IDE_NODE=linux` runs Alpine's Node instead, which is also what happens for the options and the other native packages that need it. The metadata of packages are read ahead, in parallel, and without the fields which an installation ignores (35 of the 39 MB about `vite` are the text of its licence): `npm install` of a React project takes 17 s instead of 40. Keys, signatures and ciphers are computed by Mbed TLS and Monocypher, in WebAssembly.
- **Databases.** `node:sqlite`, `better-sqlite3` and `sqlite3` share one SQLite in WebAssembly, on the files of the project: 1000 queries take 65 ms instead of 1233. What is missing: extensions, databases opened from a descriptor, and `journal_mode = wal`, which stays `delete` (a database left with a log is read, completed and written). These programs lock a database among themselves, not against those that run on Linux. The `sqlite3` of the terminal is native too, with completion and history.
- **Projects** are kept in IndexedDB, as a journal of their changes: 20,000 files are saved in 0.3 s and opened in 0.6. The *File* menu creates, imports, downloads and deletes them. `?project=name` opens one, `?open=owner/repo` or `?open=owner/repo@branch` a repository of GitHub, A project from a link is opened without trust: its tasks and most extensions wait for an answer.
- **Folders of the computer.** *Project: Open Folder of This Computer...* makes a project of a folder and keeps both the same: what a program or the editor writes goes to the folder, and what other programs change there arrives in the project. A file changed on both sides is asked about, and emptying one side deletes nothing from the other. `node_modules`, `_build`, `target`, `.venv` and `__pycache__` stay on their side. Needs a Chromium browser, and folders of less than 512 MB.
- **Sharing.** The *Share* panel makes a link of the project, of chosen files or of the open one, at the current line. The files are in the link itself. For a repository, the link only has its address, its commit and what changed since. It can also ask the visitor to install the same packages and extensions, run a command and show its port. A visitor signed in to GitHub is warned before the command runs, unless it only reads files of the project: a program could use the sign-in. *Shorten* keeps the same content on the server for a chosen time, encrypted with a key that only the link has. The panel also gives a QR code, a badge for a README, and an `<iframe>` that runs in any page of Chromium browsers.
- **Live sessions.** The same panel invites others to the project as it is: they type in the same files, see each other's cursors, and use the terminals, language servers and previews of the machine of the host, or only look. Everything passes through the server of the IDE (`/api/live`), encrypted with a key that only the link has. A session ends with the tab that started it.
- **Git** is the extension of VS Code. *Clone* and *Publish to GitHub* sign in with a personal access token, kept in IndexedDB.
- **Previews.** *Ports: Open Preview...* shows a server of the guest, in the IDE or in a tab. Its pages are on another origin, so they cannot read the IDE or its projects. Cookies, WebSockets, routers and hot reloads (Vite) work there.
- **Network.** Programs of the guest reach HTTP and HTTPS addresses only. The page sends their requests: directly when the site allows it, else through a proxy that accepts the package registries and Git hosts of `web/proxied-hosts.json`. These requests, with the credentials of a `git push`, then pass through the server of the IDE.
- **Tabs** share one machine, its files and its processes, even on different projects. When the tab that runs it is closed, the others start again.
- **Offline.** Once opened, the IDE starts without a network, with the programs already used, and the browser can install it as an application.
- **Storage.** The disk of the machine is in the browser's private file system (OPFS). *Machine: Free Space...* empties the caches of package managers, and *Machine: Reset Machine...* starts again from a clean system, with the same projects and extensions.

Emulated programs that compute a lot are slow: the server of `redhat.java` takes minutes to start, and GHC needs 2.3 GB.

## Usage

Needs Node 26+, pnpm, cmake, ninja, rsync, rustup, clang 21+, Ruby 3.0+, bc, bison, flex and e2fsprogs, and for the OCaml tools [emsdk](https://github.com/emscripten-core/emsdk) in `~/tools/emsdk` and an opam switch:

```sh
opam switch create client-ide --no-switch ocaml-base-compiler.4.14.4
opam pin add --switch=client-ide c_of_ocaml.0.2.0 git+https://github.com/rboudrouss/C_of_ocaml.git
opam pin add --switch=client-ide ocaml-emcc git+https://github.com/rboudrouss/ocaml-emcc.git
OPAMKEEPBUILDDIR=1 opam install --switch=client-ide --deps-only ocaml-lsp-server.1.21.0-4.14 ocamlformat.0.30.0
```

```sh
pnpm install
make         # build the programs, the guest's image and the site (hours for clang and clangd, needs several GB)
make preview # the IDE at http://localhost:4173
make dev     # the same from the sources, reloaded at each change
make test    # compare what the programs produce with what the emulated ones do, and drive the IDE in Chromium
make bench   # compile the same files with both clangs in the guest
make bench-browser   # the same in headless Chromium, after make test or make bench
make bench-download  # what the page downloads, for each language
make container       # an image that serves the IDE on port 8080
make deploy          # push it to CONTAINER and deploy the Coolify application COOLIFY_APP
SITE=https://ide.rboud.com/ node tests/ide.mjs   # drive a deployed IDE in Chromium
```

What the native programs ask again of the files outside of the project (what a name stands for, lists of directories, small files) is answered in their own thread (`deps/unkernel/patches/0026-files-without-the-guest.patch`): 10 to 25 µs instead of 100 to 200 for a call that enters Linux. The kernel counts what changes by name, whoever changes it, and an answer is good only while the counters of its names are the same. `tests/system-files.mjs` compares what native and emulated programs see while files change.

unkernel and its Linux are built from their sources: the optimizer that made the kernel published on 11 December had removed its memory fences, and a program could wait for ever for data that had already come.

An untracked `config.mk` may set the variables at the top of the `Makefile` (`BUILD`, `JOBS`, `EXTRA_PATH`, `COOLIFY_APP`…).

The server sends static files, passes the requests to the proxied hosts on (`deploy/`) and keeps the short links in `/data/shares`, which needs a volume (`server/`): everything else runs in the browser. It needs three names: the previews of `ide.example.com` are served at `ide-ports.example.com`, and what extensions and notebooks show at `ide-webviews.example.com`, by the same container, so that neither has access to the page of the IDE. On `localhost`, use `http://ide.localhost:4173`: they are at `ports.ide.localhost` and `webviews.ide.localhost`.

## Layout

| Path | Contents |
| --- | --- |
| `web/` | the IDE: the workbench, its terminals, the machine and its files (`machine/`, all in a worker), its network (`network/`), Node (`node/`), the hosts of the extensions (`extensions/`), the previews (`ports/`), the links (`share/`) and the live sessions (`live/`) |
| `guest/` | what the guest needs besides its packages: `node.c` and `relay.c` connect its processes to the page |
| `extensions/` | the extensions written for this IDE |
| `server/` | the service that keeps the encrypted content of short links and relays live sessions |
| `deploy/` | the container that serves the IDE |
| `vm/` | starts the guest in Node, and makes the image of the browser's with its packages and programs installed, which the page fetches by parts as they are read |
| `posix/` | what WASI lacks (processes, file modes, working directory…), on the guest's own system calls: `posix.c` for wasi-sdk, `emscripten.c` for 64-bit programs built with emscripten |
| `deps/` | patches to unkernel and to the projects built for WASI. `deps/llvm/patches/0001-wasi.patch` is by Catherine, from [YoWASP](https://github.com/YoWASP/llvm-project), `*-alpine-*` are those of Alpine's own clang, as are all those of binutils and all but the last of GCC |
| `tests/` | the tests |
| `bench/` | the benchmark |

## How a native program runs

The file of a program in the guest is a stub of a kilobyte, with the address of its module. The page downloads the module from there and compiles it as it arrives, which lets the browser keep the compiled code. The kernel of the guest gives the stub to `kwwasi`, an ordinary process that stands for the program: the program itself runs in a worker, and asks `kwwasi` for its system calls.

A request goes through a small file of `/dev/shm`, which the guest and the worker both see as shared memory. In Chromium, a `stat` takes 28 µs and reading a small file 69 µs. When several calls follow each other, `kwwasi` waits for the next one without sleeping.

Installing packages means thousands of small changes to files. The native `apk` writes them in lists of 128 KB, which `kwwasi` applies in one call while `apk` decompresses the next files, and tells the page which packages it will ask for next, so that they are downloaded in the meantime. Installing Ruby, Bundler, Python and clang takes 5,400 calls instead of 37,900.

A program with threads leaves the signals it handles to one of them, so that they interrupt a computation too. That thread only gets a worker when the first signal comes: `python3 -c pass` takes 33 ms with this, instead of 45.

When a thread makes the memory grow, V8 tells the others late, and their `memory.copy` and `memory.fill` to the new part trap until then. `posix/memory.c` makes it grow long before it is used.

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
| `g++` on a file with `<iostream>` | 9.0 | 0.65 |
| `ocamlopt -c -S` of `camlinternalFormat` and `hashtbl`, from OCaml's standard library | 14.5 | 2.8 |
| `dune build` of `tests/ocaml/project` | 3.9 | 1.9 |
| The same when nothing has changed | 0.25 | 0.11 |

clangd, asked the same questions one after the other (`tests/clangd.mjs`):

| | Emulated | WASI |
| --- | --- | --- |
| Start | 0.25 | 0.68 |
| Errors of a first file in C | 1.04 | 0.43 |
| Errors of a first file with `<iostream>`, `<map>` and `<string>` | 23.2 | 1.71 |
| The same after an edit | 3.82 | 0.46 |
| Completion there, after an edit | 2.30 | 0.10 |

Commands of busybox (`tests/busybox.mjs`), in milliseconds:

| | Emulated | WASI |
| --- | --- | --- |
| `grep -rn` in `/usr/include` | 3968 | 346 |
| `awk`, 20,000 lines | 869 | 82 |
| `sort` on two keys, 20,000 lines | 6144 | 160 |
| `/usr/include` through `tar -cz` and `tar -xz` | 4048 | 1624 |
| `xxd` of 300 KB | 1311 | 111 |
| `gunzip` of 200 KB | 63 | 16 |
| `grep` in a missing file | 5 | 8 |

clangd and Python are built with threads (WASI's `wasi-threads`), which need a cross-origin isolated page. It comes without the checks of clang-tidy.

Files, in milliseconds, 1000 of 4 KB in Chromium 156 (2026-12-28), from a Node program running in the browser:

| | Project | Rest of the disk |
| --- | --- | --- |
| Write | 152 | 492 |
| Read | 83 | 316 |
| `stat` | 81 | 284 |

A project is in the memory of the worker that runs the machine, so that Node and the native programs read and write it there without asking the guest. The kernel trusts what it knows of a file for a second: a change to a path that it consulted less than 1.5 s ago, or that a program watches, goes through it.

In seconds, on a project of 3900 files of 2 KB in 300 directories, in Chromium 156 (2026-12-29):

| | Emulated | Native, through the guest | Native |
| --- | --- | --- | --- |
| `cp -r` | 7 to 9 | 19.5 | 1.2 |
| `tar -c` | | 6.5 | 0.6 |
| `tar -x` | | 12.6 | 2.9 |

## C and C++

`cc`, `clang`, `lld`, `gcc`, `ld`, `make`, `cmake`, `ninja` and the tools for archives are native, and the programs they make are for the guest, which emulates them. `wasm-cc` and `wasm-c++` make programs for the browser itself, with the C library of WASI, what `posix/` adds to it (processes, signals, sockets, terminals) and libc++ with its exceptions. They are ordinary files of the guest that run like any other: `wasm-cc main.c -o main && ./main`, `make CC=wasm-cc CXX=wasm-c++`, `CC=wasm-cc cmake -B build`. The setting `run.toWebAssembly` makes Run File use them.

In milliseconds, in Node 26 on the machine that builds this (2026-12-30), `-O2`:

| | Emulated | WebAssembly |
| --- | --- | --- |
| N-body, 2 million steps | 1561 | 364 |
| `fib(38)`, recursive | 1057 | 137 |
| Multiplying matrices of 400 × 400 | 250 | 57 |
| `qsort` of 2 million integers | 10102 | 1358 |
| Sieve of 20 million numbers | 637 | 402 |
| A hash of 300 million bytes, one after the other | 1330 | 1167 |

These programs have 32 bits: a `long` and a pointer take 4 bytes, so that a computation on a `long` that fits on Linux may overflow. `fork`, shared libraries and those of Alpine are missing, and a debugger does not see them.

A Rust project does the same with `apk add rust-wasm` and `cargo run --target wasm32-wasip1`. The programs of `go run` always run this way.

## OCaml

Alpine ships its compilers for arm64 as portable bytecode too. [c_of_ocaml](https://github.com/rboudrouss/C_of_ocaml) turns that bytecode into C, and emscripten the C into WebAssembly with a 64-bit memory, as the compiler of a 64-bit machine needs 63-bit integers.

ocamllsp is built from its sources in the same way, with libev replaced by `Unix.select` and its work threads by plain calls. It starts `dune ocaml-merlin` for the settings of the project, so a project has to be built once in a session, and it shows the errors of a `dune build --watch` running in a terminal. Its first diagnostics take 0.9 s with the start, a completion 0.04 s.

dune and ocamlformat are built like ocamllsp. dune runs its commands, watches files and answers over RPC in a single thread. On a project that small, all the gain of a whole build comes from the compilers.

## Python

CPython is built with wasi-sdk and its threads, for the platform it would have on Alpine, so that it reads the `.pyc` files and the modules of Alpine's package. `subprocess`, `threading`, `socket`, `select`, `signal`, `sqlite3`, `pty` and the compression modules work. What is missing: `os.fork` and what needs it (`preexec_fn`), `curses`, and the extensions that `pip` finds compiled for Linux, other than those below. `/usr/bin/python3` is still Alpine's, for those. `mmap` works on a copy of the file, and writes the pages which have changed when it is flushed or closed. `multiprocessing` starts its processes with `spawn`, without shared memory: a program that gives a `Value`, an `Array` or a `Barrier` to another process needs Alpine's Python. `ctypes` calls the functions of the C library, of CPython and of the libraries that `wasm-cc -shared` made, with structures, variable arguments and callbacks. WebAssembly has no way to call a function whose type is only known when the program runs: `deps/linux/ffi.c` has the interface of libffi, for which `web/src/machine/foreign-functions.js` writes a small module per type. A library for Linux needs Alpine's Python.

The page already does the TLS of what leaves the guest, so `ssl` leaves it to do so: it works for requests to port 443, and for nothing else. `pip` runs natively with it, in half a second instead of 7 for `pip --version`. It takes the wheels for every platform first, then those of Alpine, which only `/usr/bin/python3` can load. A program that stops because it cannot load such an extension starts again with that one, unless it has already printed, written or started something.

It starts in 0.13 s against 0.3 emulated, and computes 7 to 11 times faster.

A package that has both an extension and the Python source it comes from, like those compiled by Cython or mypyc, uses the source.

The extensions of NumPy, pandas, Matplotlib, Pillow, contourpy, kiwisolver, pydantic, rpds (for `jsonschema`) and jiter (for the SDKs of OpenAI and Anthropic) are linked into it: when Python looks for one of them in a package of the same version, installed by `apk` or `pip`, it gets the native one. `pip` prefers these versions, those of Alpine, unless the project asks for others, and takes the wheel for glibc when there is none for musl, as its extensions are not used. Importing pandas takes 1 second instead of 14.

Those of SciPy and scikit-learn are shared libraries, in `/opt/wasm/lib`, which are only read when they are imported. WASI has no `dlopen`: `web/src/machine/dynamic-linker.js` links them into the running program, each of them in about 1 ms, and once more in every thread, as threads share the memory of a program but not its functions. `deps/python/libraries` has what compiles them, and Python gives them its API and all of the C and C++ libraries, which adds 1 MB to it. An export costs time at each start, needed or not: `deps/python/symbols-on-demand.mjs` turns these 7,800 into a table that is only filled when a library is linked. The Fortran that SciPy still has comes from OpenBLAS, whose LAPACK is in C: `deps/openblas/normalize.py` makes its functions have the signatures they are called with, as WebAssembly checks them. The 105 modules load, and `tests/python/science.py` prints the same digits as on Linux in 7 s instead of 38. `CLIENT_IDE_DEBUG=1` tells why a library could not be linked.

Any other extension in C or C++ can be compiled in the browser, by its own clang: `pip install` does so when there is no wheel for Linux, or with `--no-binary`. `compile-extensions` does it for the installed packages whose wheel is for Linux, from the sources of the same version, and puts the result next to it, so that both Pythons work: `regex` takes 20 s, once. `guest/sdk` has the compilers' wrappers and the image the headers of WASI, Python and NumPy. An extension that needs a library of Linux, or Rust, does not compile. Many declare fewer parameters than Python passes, which WebAssembly refuses: `deps/python/patches/0011-calls-of-linked-functions.patch` counts them.

The Rust ones, pydantic's, rpds and jiter, are ordinary crates compiled for `wasm32-wasip1-threads` as static libraries. pydantic passes its own tests, validates 38 times faster than emulated, and a FastAPI application starts and answers in 1.8 s instead of 16.

The page gives basedpyright the source of the packages that the project imports, those of its `.venv` if it has one, so that they are completed and checked.

`import numpy` takes 0.25 s instead of 2.5, and computations are 4 to 18 times faster. Its own tests pass, except those which load a library with `ctypes` and a few described below. About 72,000 of pandas' tests do too, and 7 fail: they expect 32-bit integers on such a platform, or a file that is not published. `deps/numpy/patches` fills two gaps:

- WebAssembly has no floating-point status flags, from which NumPy gets its warnings. They are deduced from the inputs and the results of each loop instead. An underflow and an overflow in `dot` go unnoticed.
- NumPy's default integer is that of an address, so 32 bits here. It is made of 64 bits, as on Linux. Only the results which are indices (`argsort`, `nonzero`...) have 32.

The first Matplotlib figure takes 3 s instead of 36, to the same pixels. Pillow reads and writes JPEG, WebP and what needs no library, but not TIFF compressed by libtiff, JPEG 2000 nor AVIF.

`tkinter` is linked too, with Tcl, Tk and the X11 libraries: `import tkinter`, `turtle` or `plt.show()` work without installing anything else. A Tk window opens in 0.6 s, a Matplotlib one in 2 s. Xwayland, which draws them, is still emulated.

## Go

Go compiles itself to WebAssembly, but only for JavaScript or bare WASI, without processes or sockets. `deps/go` adds a target, `linux/wasm`: its system calls are those of the guest's kernel, so files, processes, signals and network work as on any Linux. The toolchain and gopls are built for it, and it is also the default target of `go build` in the guest: the programs of the user run natively too, up to 6 times slower than on the host's CPU and 1.6 to 8 times faster than emulated. `GOARCH=arm64 go build` makes an ordinary Linux program.

What is missing:

- goroutines all run on one thread;
- cgo, and writable shared `mmap`;
- `golang.org/x/sys/unix`, whose published versions do not know this target. `deps/go/x-sys.sh` adds it to a vendored copy.

The image comes with the standard library compiled, and with gopls's analysis of it: 160 MB, without which a first build takes minutes.

`deps/go/patches/0002-hash-of-a-nil-interface-on-wasm.patch` fixes a crash when a nil interface is looked up in a map of more than about 900 entries. It is upstream's [#83042](https://github.com/golang/go/issues/83042), fixed after Go 1.27.5.

## Rust

`rustc`, `cargo`, rustdoc, clippy, rustfmt and rust-analyzer are those of the version that Alpine has, with its LLVM 22: the programs of `/usr/bin` become the native ones when `apk` installs that version, and stay Alpine's for another. rustdoc, clippy and rustfmt are the same program as `rustc` under other names, since all contain the compiler. `tests/rust.mjs` checks that they print the same as Alpine's. `deps/rustc` started from [bjorn3's work](https://github.com/bjorn3/rust/tree/compile_rustc_for_wasm20) on running rustc on WASI.

- A procedural macro is an ordinary Linux library, that a WebAssembly program cannot load: `proc-macro-host`, a small emulated process, runs them for rustc, and rust-analyzer uses the server that comes with Rust.
- WASI has no `mmap`: the metadata of the libraries are read by parts when they are looked at, 12 MB of the 91 of the standard library. It makes each start of rustc 0.4 s shorter. The linker leaves them out too (`deps/llvm/patches/0013-lld-without-rust-metadata.patch`): it reads 27 MB instead of 117 for a small program.
- What the native programs read of the system's files stays in memory that they share (`deps/unkernel/patches/0016-pages-kept-for-all-programs.patch`): four compilers at once no longer wait for one another in the kernel, and take 1.4 s for four small programs instead of 2.9. Only files of root that nobody else may change are kept, 512 MB at most.
- The engine limits the depth of the calls, which rustc exceeds on deep expressions: it goes on on another stack, with JavaScript Promise Integration.

In seconds, in Chromium 156, for a project that uses serde with its macros, serde_json and regex (2026-12-30):

| | Emulated | Native |
| --- | --- | --- |
| `cargo build` | 656 | 26, 37 the first time |
| The same after a change of `main.rs` | 107 | 1.5 |
| `cargo check` | 318 | 9 |
| `rust-analyzer analysis-stats` (in Node) | 174 | 13.4 |

## Zig

`zig` is the 0.16.0 that Alpine has, with its LLVM: a copy of `/usr/bin/zig` is kept as `zig.emulated`. The compiler believes that it runs on Linux, on an architecture that does not exist, 32 bits of WebAssembly: `deps/zig-compiler/patches` adds it to the standard library, and `linux.c` does its system calls with the POSIX layer of the other programs. `zls`, the language server, is built in the same way.

- It still compiles for others: Linux, Windows, macOS and WASI, on ARM, AVR, RISC-V, WebAssembly and x86. LLVM's other targets are left out.
- `zig cc`, `zig ar` and the linkers are the ones that `cc` and `ld` already use. The C and C++ libraries of another target are compiled the first time: 1,300 files and 100 s for musl.
- It writes the bitcode of LLVM 21, which LLVM 22 reads differently in one case, integers of more than 64 bits (`0004-llvm-22.patch`).
- Building it needs 4 GB of memory and about 15 minutes for the compiler alone.

| Seconds, in Node | Emulated | Native |
| --- | --- | --- |
| `zig run` of a program of 4 lines, the first time | 290 | 6 to 17 |
| The same after a change | 113 | 4.2 |
| An error of type | 165 | 1 |
| `zig build run` of what `zig init` creates, the first time | | 17 |

## PHP

`php85` is the 8.5.13 that Alpine has, with its paths and its `/etc/php85`: a copy of `/usr/bin/php85` is kept as `php85.emulated`. Composer, Laravel, PHPUnit and `php -S` run with it.

- The usual extensions are inside, without installing their packages: curl, DOM, GD, mbstring, MySQL, OpenSSL, Phar, sodium, SQLite, zip and the others of `PHP_EXTENSIONS`. When the configuration loads another one that Alpine has installed, as intl, gmp or pcntl, the emulated PHP takes over.
- Xdebug is inside, but only loaded when it is asked for, by `XDEBUG_MODE`, `xdebug.mode` or `zend_extension=xdebug`: `XDEBUG_MODE=coverage vendor/bin/phpunit --coverage-text` needs nothing else.
- A fiber has its own stack in the engine, by JSPI (`deps/linux/stacks.c`).
- A recursion without end is an `Error`, *Maximum call stack size reached*, as PHP does where it knows the size of the stack.

| Milliseconds, in Node | Emulated | Native |
| --- | --- | --- |
| Calls: Fibonacci of 30 | 1098 | 173 |
| Sorting 300,000 numbers, twice | 6769 | 520 |
| 300,000 MD5 and a regular expression | 746 | 94 |
| 1,000,000 writes in an array | 2881 | 289 |
| Mandelbrot | 571 | 94 |
| 3,000,000 calls of a method | 2084 | 232 |

`composer create-project laravel/laravel` takes 27 s, `artisan test` 1 s, and `artisan serve` answers in 30 ms.

## Ruby

`ruby` is the 3.4.13 that Alpine has, with its paths, its gems and the standard library of its package: a copy of `/usr/bin/ruby` is kept as `ruby.emulated`. RubyGems, Bundler, RSpec, Sinatra, Rails and Puma run with it.

- The C extensions of the standard library are inside, with OpenSSL and libyaml.
- The extensions of gems are compiled in the browser by its own clang, when the gem is installed: `deps/ruby/sdk` has what this needs, with SQLite, libxml2, libxslt, OpenSSL, zlib and libyaml to link with. Those of 35 gems are already compiled for the current version (`deps/ruby/extensions.txt`), nokogiri, sqlite3, puma, ffi, openssl and bootsnap among them. An extension that needs Rust or another library of Linux does not compile.
- `ffi` and `fiddle` call the C library and the libraries that `wasm-cc -shared` makes, as `ctypes` does in Python.
- The garbage collector looks for objects on the stack, where WebAssembly does not let it see local variables: `deps/ruby/spill-pointers.mjs` rewrites the program, and each extension, so that the values which may be objects are also in memory during calls.
- A fiber has its own stack in the engine, and a deep recursion goes on in a new one, so that its limit is that of Ruby: *stack level too deep* is raised after as many calls.
- There is no `fork`. Puma runs in single mode, and `rails test` in a single process.
- When a program loads an extension that Alpine has compiled for Linux, the emulated Ruby starts it again, unless it has already printed, written or started something.

| Milliseconds, in Node | Emulated | Native |
| --- | --- | --- |
| `ruby -e 1` | 1560 | 240 |
| Calls: Fibonacci of 30 | 1240 | 143 |
| Sorting 300,000 numbers, twice | 2474 | 689 |
| 300,000 strings counted in a hash | 4786 | 269 |
| 100,000 MD5 and a regular expression | 6465 | 352 |
| 5,000 objects to JSON and back, 20 times | 3273 | 191 |

`gem install rails` takes 23 s, `rails new` 55 s, and `rails server` answers 2 s after its start, then in 30 ms.

`ruby-lsp` is in the image, with its gems, and starts for the first Ruby file. The Testing view lists the tests of RSpec and Minitest, without running anything, and runs them.

## Java

Java is Alpine's, emulated. Its archive of classes ready to use is replaced by one that also has those of the compiler (`vm/java-classes.mjs`), for the version of the JDK that was current when the image was built. `java` and `javac` go through a launcher, `guest/java/launcher.c`, that chooses the serial collector, and the fast compiler for short runs, unless the command chooses a collector.

| Seconds, in Node | Alpine's | With both |
| --- | --- | --- |
| `javac` of `guest/java/Usual.java` | 29.0 | 11.0 |
| `java Exit.java`, one line | 13.5 | 5.7 |

## Git

`git` is built from the version that Alpine has, `tests/git/commands.sh` prints the same with both. WebAssembly has no `fork`: `deps/git/patches` starts programs with `posix_spawn`, and the automatic maintenance goes on in the background once it has told `git` that it no longer needs it. The scripts and the rarely used programs of `/usr/libexec/git-core` are still Alpine's.

`git-remote-https` leaves the TLS to the page, as Python does: `deps/curl/page.c` is a TLS library for curl which sends everything in plain text. For another port than 443 or a server of the guest, it hands over to Alpine's.

`curl` is native too, but with a real OpenSSL, so that it reaches any server: `curl --version` takes 0.17 s.

| | Emulated | Native |
| --- | --- | --- |
| `git clone` of Flask (13 MB) | 14 to 28 s | 4 to 5 s |
| `git index-pack` of its 26,000 objects | 11 s | 1.4 s |
| `git log --oneline` | 1.7 s | 0.4 s |
| `git blame` of a file of 1,700 lines | 1.2 s | 0.15 s |
| `git config user.name` | 3.4 ms | 6.2 ms |

## Download size

The guest's image is an erofs file system compressed with zstd, which the guest's kernel reads by itself: 340 MB instead of 1200. `vm/pack.mjs` starts it once uncompressed, records the files that each language reads, and puts them side by side, so that the page fetches few and large parts. The native programs are not in it: the page downloads the module of each one, compressed with brotli, when it first runs. The browser keeps everything.

`make bench-download`, from this machine to itself (Chromium 156, 2026-12-28):

| | First visit | Next visit |
| --- | --- | --- |
| Opening the page (a real server compresses its JavaScript) | 24.9 MB, 7.1 s | 0, 3.6 s |
| `make` in C | 23.6 MB, 1.7 s | 0, 1.1 s |
| A C file, which starts clangd | 7.5 MB, 2.0 s | 0, 2.0 s |
| `python` | 2.4 MB, 0.3 s | 0, 0.3 s |
| A Python file, which starts basedpyright | 3.2 MB, 3.3 s | 0, 2.8 s |
| `dune build` | 5.9 MB, 1.6 s | 0, 1.3 s |
| An OCaml file, which starts ocamllsp | 2.2 MB, 1.1 s | 0, 1.2 s |
| `go run` | 22.5 MB, 4.4 s | 0, 1.3 s |
| A Go file, which starts gopls | 8.4 MB, 9.0 s | 0, 2.9 s |
| All of it | 101 MB | 0 |
