SHELL := /bin/bash
.ONESHELL:
.SHELLFLAGS := -eu -o pipefail -c
.DELETE_ON_ERROR:
.PHONY: all unkernel llvm ocaml python go apk busybox image site dev preview test bench bench-browser bench-download container deploy

all: unkernel llvm ocaml python go apk busybox image site

-include config.mk

BUILD ?= $(CURDIR)/_build
OUT ?= $(BUILD)/out
JOBS ?= $(shell echo $$(( ($$(nproc) + 1) / 2 )))
NICE ?= nice -n 19 ionice -c 3
EXTRA_PATH ?=
EMSDK ?= $(HOME)/tools/emsdk
OCAML_SWITCH ?= client-ide
export PATH := $(if $(EXTRA_PATH),$(EXTRA_PATH):)$(PATH)

SRC := $(BUILD)/src
DL := $(BUILD)/dl

wasi-sdk_URL := https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-35/wasi-sdk-35.0-x86_64-linux.tar.gz
wasi-sdk_SHA := 92848e3c1e3ba924d88489232ab916af7e7ff143ae9dd5f0e437ee0ba4e88d72

llvm_VERSION := 22.1.3
llvm_URL := https://github.com/llvm/llvm-project/releases/download/llvmorg-$(llvm_VERSION)/llvm-project-$(llvm_VERSION).src.tar.xz
llvm_SHA := 2488c33a959eafba1c44f253e5bbe7ac958eb53fa626298a3a5f4b87373767cd

zig_URL := https://ziglang.org/download/0.16.0/zig-x86_64-linux-0.16.0.tar.xz
zig_SHA := 70e49664a74374b48b51e6f3fdfbf437f6395d42509050588bd49abe52ba3d00

unkernel_COMMIT := a4099b4373250bdba9ac6b5809f465d5b6aab9b1
unkernel_URL := https://github.com/pithings/unkernel/archive/$(unkernel_COMMIT).tar.gz
unkernel_SHA := 5ae2f8e6268a127c5415e330b0768589f22565aa58a161f40f6047b963246a0c

ocaml_URL := https://dl-cdn.alpinelinux.org/alpine/v3.24/community/aarch64/ocaml-byte-4.14.4-r0.apk
ocaml_SHA := ea16bf35292757e69dcfdb7901db9d5487fd96af8f6d6b059b2448e0e825d08c

lua_URL := https://www.lua.org/ftp/lua-5.4.9.tar.gz
lua_SHA := 2335b6c582a52654f94612bf10d2f4672805d05329aa6568b1d8cd9e5c6fb8e6

vscode_URL := https://github.com/microsoft/vscode/archive/refs/tags/1.148.0.tar.gz
vscode_SHA := 6dce37185f4be39d8e217e43f4008212cad38d069e1920d079194c8090f78b45

ocaml-platform_URL := https://github.com/ocamllabs/vscode-ocaml-platform/archive/refs/tags/2.4.0.tar.gz
ocaml-platform_SHA := 02ee3db782570590c1b13571f234bb84f95130a4b46cc0a61101d862358750ea

ocaml-lsp-server_URL := https://github.com/ocaml/ocaml-lsp/releases/download/1.21.0-4.14/lsp-1.21.0-4.14.tbz
ocaml-lsp-server_SHA := f2de91772b72116d4746e1208c28ebe61a09e000313c9af92a0616df639637ec

dune_URL := https://github.com/ocaml/dune/releases/download/3.22.2/dune-3.22.2.tbz
dune_SHA := c2ccf8bc6b17afa47c450297357496303aa7c8680e329b79d98c68e35013a118

ocamlformat_URL := https://github.com/ocaml-ppx/ocamlformat/releases/download/0.30.0/ocamlformat-0.30.0.tbz
ocamlformat_SHA := 586a5cc2f4aa5949d2059189eb2dd25d3505fc9224f4b07b994ca819ec640de4

go_URL := https://go.dev/dl/go1.26.12.linux-amd64.tar.gz
go_SHA := 625e6b3f7170876645a980a9c5813c1bba8b3182ba2d06f002b8dcbb599b9f1f

python_URL := https://www.python.org/ftp/python/3.14.11/Python-3.14.11.tar.xz
python_SHA := 700b6544c39dab58dcde2d9358e77a3408995aa1bf9fa6eb51105432fe4e6335

numpy_URL := https://files.pythonhosted.org/packages/d0/ad/fed0499ce6a338d2a03ebae59cd15093910c8875328855781952abf6c2fe/numpy-2.4.6.tar.gz
numpy_SHA := f3a3570c4a2a16746ac2c31a7c7c7b0c186b95ce902e33db6f28094ed7387dda

cython_URL := https://files.pythonhosted.org/packages/ff/fa/d3c15189f7c52aaefbaea76fb012119b04b9013f4bf446cb4eb4c26c4e6b/cython-3.2.4-py3-none-any.whl
cython_SHA := 732fc93bc33ae4b14f6afaca663b916c2fdd5dcbfad7114e17fb2434eeaea45c

zlib_URL := https://github.com/madler/zlib/releases/download/v1.3.1/zlib-1.3.1.tar.xz
zlib_SHA := 38ef96b8dfe510d42707d9c781877914792541133e1870841463bfa73f883e32

apk_URL := https://gitlab.alpinelinux.org/alpine/apk-tools/-/archive/v3.0.15/apk-tools-v3.0.15.tar.gz
apk_SHA := 98dc1c6b1dc502e720e8e083e55ec12729e72e218873f0fb1c586b94e6170fa5

mbedtls_URL := https://github.com/Mbed-TLS/mbedtls/releases/download/mbedtls-3.6.5/mbedtls-3.6.5.tar.bz2
mbedtls_SHA := 4a11f1777bb95bf4ad96721cac945a26e04bf19f57d905f241fe77ebeddf46d8

busybox_URL := https://busybox.net/downloads/busybox-1.37.0.tar.bz2
busybox_SHA := 3311dff32e746499f4df0d5df04d7eb396382d7e108bb9250e7b519b837043a4

bzip2_URL := https://sourceware.org/pub/bzip2/bzip2-1.0.8.tar.gz
bzip2_SHA := ab5a03176ee106d3f0fa90e381da478ddae405918153cca248e682cd0c4a2269

xz_URL := https://github.com/tukaani-project/xz/releases/download/v5.8.2/xz-5.8.2.tar.xz
xz_SHA := 890966ec3f5d5cc151077879e157c0593500a522f413ac50ba26d22a9a145214

zstd_URL := https://github.com/facebook/zstd/releases/download/v1.5.7/zstd-1.5.7.tar.gz
zstd_SHA := eb33e51f49a15e023950cd7825ca74a4a2b43db8354825ac24fc1b7ee09e6fa3

sqlite_URL := https://sqlite.org/2026/sqlite-autoconf-3550000.tar.gz
sqlite_SHA := 1d9c4569215c99f8e8e1c4a8aa405a89105de45bb1ce010a6bfba9dfa74049e8

mesa_URL := https://archive.mesa3d.org/mesa-26.1.6.tar.xz
mesa_SHA := 5296b88a0f1e012e2cb9ada150a2bbadf728ca81e5a4fb2ab43c83a4d2158606

rust_VERSION := 1.98.1

nil_URL := https://github.com/oxalica/nil/archive/refs/tags/2025-06-13.tar.gz
nil_SHA := 8c4123717827d6e386925a40bacfeb9ee9bc619c6a09edf92c20582ad2d09663

nix-ide_URL := https://open-vsx.org/api/jnoortheen/nix-ide/0.5.13/file/jnoortheen.nix-ide-0.5.13.vsix
nix-ide_SHA := e49a78b25c0815499bbac4d994ec3cb435cb1339e45574bb6f3671991a22b58d

.PRECIOUS: $(SRC)/%/.fetched
$(SRC)/%/.fetched:
	mkdir -p $(DL) $(SRC)/$*
	archive=$(DL)/$(notdir $($*_URL))
	[ -f $$archive ] || curl -fL -o $$archive $($*_URL)
	echo "$($*_SHA)  $$archive" | sha256sum -c
	$(NICE) tar xf $$archive -C $(SRC)/$* --strip-components=1
	for p in $(sort $(wildcard $(CURDIR)/deps/$*/patches/*.patch)); do patch -d $(SRC)/$* -p1 < $$p; done
	touch $@

$(SRC)/nix-ide/.fetched:
	mkdir -p $(DL) $(@D)
	archive=$(DL)/$(notdir $(nix-ide_URL))
	[ -f $$archive ] || curl -fL -o $$archive $(nix-ide_URL)
	echo "$(nix-ide_SHA)  $$archive" | sha256sum -c
	unzip -qo $$archive 'extension/*' -x 'extension/dist/extension.js*' -d $(SRC)/nix-ide
	touch $@

$(SRC)/cython/.fetched:
	mkdir -p $(DL) $(@D)
	archive=$(DL)/$(notdir $(cython_URL))
	[ -f $$archive ] || curl -fL -o $$archive $(cython_URL)
	echo "$(cython_SHA)  $$archive" | sha256sum -c
	unzip -qo $$archive -d $(@D)
	touch $@

UNKERNEL := $(SRC)/unkernel
WASI_CC := $(SRC)/wasi-sdk/bin/clang
POSIX := $(BUILD)/posix
POSIX_SOURCES := $(wildcard posix/*.c)
POSIX_SOURCES := $(filter-out posix/emscripten.c posix/ocaml-spawn.c,$(POSIX_SOURCES))
POSIX_WRAPPED := __wasi_fd_read __wasi_fd_write __wasi_poll_oneoff abort accept accept4 access chdir chmod clock_nanosleep dup dup2 dup3 \
  faccessat fchmod fchmodat fcntl fstat fstatat fstatvfs getsockopt inet_ntop inet_pton ioctl isatty lstat nanosleep open openat \
  pipe pipe2 poll raise recv select send shutdown signal sleep stat statvfs strerror sysconf uname \
  usleep
POSIX_REAL := __wasi_fd_read __wasi_fd_write __wasi_poll_oneoff chdir inet_ntop inet_pton sysconf

unkernel: $(OUT)/unkernel/kwwasi $(OUT)/unkernel/node/wasi.mjs

UNPACK := $(BUILD)/unpack
UNPACK_CC := $(WASI_CC) --no-default-config --sysroot=$(SRC)/wasi-sdk/share/wasi-sysroot
$(OUT)/unpack/unpack.wasm: deps/unpack/unpack.c $(SRC)/xz/.fetched $(SRC)/zstd/.fetched $(SRC)/wasi-sdk/.fetched
	mkdir -p $(@D) $(UNPACK)
	cd $(UNPACK)
	$(SRC)/xz/configure $(XZ_OPTIONS) --disable-encoders CC="$(UNPACK_CC)" CFLAGS=-O2 AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib
	$(NICE) $(MAKE) -j $(JOBS)
	$(UNPACK_CC) -O3 -mexec-model=reactor -I$(SRC)/xz/src/liblzma/api -I$(SRC)/zstd/lib -DZSTD_DISABLE_ASM -Wl,--strip-all,--max-memory=1073741824 \
	  $(CURDIR)/$< $(SRC)/zstd/lib/common/*.c $(SRC)/zstd/lib/decompress/*.c src/liblzma/.libs/liblzma.a -o $@

$(OUT)/unkernel/kwwasi: $(UNKERNEL)/.fetched $(SRC)/zig/.fetched
	mkdir -p $(@D)
	$(SRC)/zig/zig cc -target aarch64-linux-musl -mcpu=generic -static -O2 -s -o $@ $(UNKERNEL)/guest/src/kwwasi.c

$(OUT)/unkernel/node/wasi.mjs: $(UNKERNEL)/.fetched
	sed -i 's/wasi-entry\.ts"/wasi-entry.mjs"/' $(UNKERNEL)/js/node/wasi.ts $(UNKERNEL)/js/web/wasi.ts
	for platform in node web; do
	  node_modules/.bin/esbuild $(UNKERNEL)/js/$$platform/*wasi.ts $(UNKERNEL)/js/$$platform/*wasi-entry.ts \
	    --bundle --format=esm --target=es2024 --external:node:* --out-extension:.js=.mjs --outdir=$(OUT)/unkernel/$$platform
	done

$(POSIX)/threads/% $(OUT)/bin/clangd: THREADS_FLAGS := --target=wasm32-wasip1-threads -pthread
$(POSIX)/threads/%: CONFIG_PREFIX := wasm32-unknown-wasip1-threads-

$(POSIX)/libposix.a $(POSIX)/threads/libposix.a: $(POSIX_SOURCES) posix/linux.h $(wildcard posix/include/*.h posix/include/sys/*.h) $(SRC)/wasi-sdk/.fetched
	mkdir -p $(@D)
	for source in $(POSIX_SOURCES:posix/%.c=%); do
	  $(WASI_CC) $(THREADS_FLAGS) -O2 -Wall -Wno-unused-function -isystem $(CURDIR)/posix/include -c posix/$$source.c -o $(@D)/$$source.o
	done
	$(SRC)/wasi-sdk/bin/llvm-ar rcs $@ $(POSIX_SOURCES:posix/%.c=$(@D)/%.o)

$(POSIX)/.installed $(POSIX)/threads/.installed: %/.installed: %/libposix.a
	for config in clang clang++; do
	  printf '%s\n' '--sysroot=<CFGDIR>/../share/wasi-sysroot' '-isystem $(CURDIR)/posix/include' \
	    '$$$<' '$$-lwasi-emulated-signal' $(POSIX_WRAPPED:%='$$-Wl,--wrap=%') $(POSIX_REAL:%='$$-Wl,--undefined=%') > $(SRC)/wasi-sdk/bin/$(CONFIG_PREFIX)$$config.cfg
	done
	touch $@

$(BUILD)/tests/posix: tests/posix.c $(POSIX)/.installed
	mkdir -p $(@D)
	$(WASI_CC) -O2 -Wall $< -o $@

$(BUILD)/tests/posix-threads: tests/posix.c $(POSIX)/threads/.installed
	mkdir -p $(@D)
	$(WASI_CC) --target=wasm32-wasip1-threads -pthread -Wl,--import-memory,--export-memory,--max-memory=268435456 -O2 -Wall $< -o $@

TBLGEN := $(BUILD)/llvm-tblgen
LLVM_OPTIONS := -Wno-dev -DCMAKE_BUILD_TYPE=Release -DLLVM_TARGETS_TO_BUILD="AArch64;WebAssembly" \
  -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_BENCHMARKS=OFF -DLLVM_INCLUDE_EXAMPLES=OFF \
  -DLLVM_ENABLE_ZLIB=OFF -DLLVM_ENABLE_ZSTD=OFF -DLLVM_ENABLE_LIBXML2=OFF
WASI_DEFINES := -D_WASI_EMULATED_MMAN
WASI_LINK_FLAGS := -lwasi-emulated-mman \
  -Wl,--max-memory=4294967296 -Wl,-z,stack-size=8388608,--stack-first,--strip-all
LLVM_WASI_OPTIONS = -DCMAKE_TOOLCHAIN_FILE=$(SRC)/wasi-sdk/share/cmake/wasi-sdk-p1.cmake \
  -DCMAKE_C_FLAGS="$(strip $(WASI_DEFINES) $(THREADS_FLAGS))" -DCMAKE_CXX_FLAGS="$(strip $(WASI_DEFINES) $(THREADS_FLAGS))" \
  -DCMAKE_EXE_LINKER_FLAGS="$(WASI_LINK_FLAGS)" \
  -DLLVM_DEFAULT_TARGET_TRIPLE=aarch64-alpine-linux-musl -DLLVM_HOST_TRIPLE=aarch64-alpine-linux-musl \
  -DLLVM_NATIVE_TOOL_DIR=$(TBLGEN)/bin -DCMAKE_DISABLE_PRECOMPILE_HEADERS=ON \
  -DLLVM_ENABLE_PIC=OFF -DLLVM_BUILD_STATIC=ON -DLLVM_ENABLE_CRASH_OVERRIDES=OFF \
  -DCLANG_CONFIG_FILE_SYSTEM_DIR=/etc/clang22 \
  -DLLVM_ENABLE_BACKTRACES=OFF -DLLVM_INCLUDE_UTILS=OFF -DLLVM_INCLUDE_DOCS=OFF \
  -DCLANG_ENABLE_STATIC_ANALYZER=OFF -DCLANG_INCLUDE_TESTS=OFF -DCLANG_INCLUDE_DOCS=OFF -DCLANG_PLUGIN_SUPPORT=OFF
LLVM_NAMES := clang clang++ clang-22 clang++-22 cc c++ lld ld ld.lld
LLVM_LEFT_OUT := LLVM_TOOL_DSYMUTIL LLVM_TOOL_LLVM_AR LLVM_TOOL_LLVM_CGDATA LLVM_TOOL_LLVM_CXXFILT LLVM_TOOL_LLVM_DEBUGINFOD \
  LLVM_TOOL_LLVM_DEBUGINFOD_FIND LLVM_TOOL_LLVM_DWP LLVM_TOOL_LLVM_GSYMUTIL LLVM_TOOL_LLVM_IFS LLVM_TOOL_LLVM_LIBTOOL_DARWIN \
  LLVM_TOOL_LLVM_LIPO LLVM_TOOL_LLVM_ML LLVM_TOOL_LLVM_MT LLVM_TOOL_LLVM_NM LLVM_TOOL_LLVM_OBJCOPY LLVM_TOOL_LLVM_OBJDUMP \
  LLVM_TOOL_LLVM_RC LLVM_TOOL_LLVM_READOBJ LLVM_TOOL_LLVM_SIZE LLVM_TOOL_LLVM_SYMBOLIZER LLVM_TOOL_SANCOV \
  CLANG_TOOL_CLANG_SCAN_DEPS CLANG_TOOL_CLANG_INSTALLAPI

llvm: $(OUT)/bin/llvm $(OUT)/bin/clangd

$(TBLGEN)/bin/clang-tblgen: $(SRC)/llvm/.fetched
	cmake --fresh -G Ninja -S $(SRC)/llvm/llvm -B $(TBLGEN) $(LLVM_OPTIONS) -DLLVM_ENABLE_PROJECTS=clang
	$(NICE) ninja -C $(TBLGEN) -j $(JOBS) llvm-tblgen clang-tblgen llvm-min-tblgen
	touch $@

$(OUT)/bin/llvm: $(TBLGEN)/bin/clang-tblgen $(POSIX)/.installed
	cmake --fresh -G Ninja -S $(SRC)/llvm/llvm -B $(BUILD)/llvm $(LLVM_OPTIONS) $(LLVM_WASI_OPTIONS) \
	  -DLLVM_ENABLE_PROJECTS="clang;lld" -DLLVM_ENABLE_THREADS=OFF \
	  -DLLVM_TOOL_LLVM_DRIVER_BUILD=ON $(LLVM_LEFT_OUT:%=-D%_BUILD=OFF)
	rm -f $(BUILD)/llvm/bin/llvm
	$(NICE) ninja -C $(BUILD)/llvm -j $(JOBS) llvm-driver clang-resource-headers
	mkdir -p $(OUT)/bin $(OUT)/lib/clang
	cp $(BUILD)/llvm/bin/llvm $@
	for name in $(LLVM_NAMES); do ln -sf llvm $(OUT)/bin/$$name; done
	cp -r $(BUILD)/llvm/lib/clang/22 $(OUT)/lib/clang/

$(OUT)/bin/clangd: WASI_LINK_FLAGS += -Wl,--import-memory,--export-memory
$(OUT)/bin/clangd: $(TBLGEN)/bin/clang-tblgen $(POSIX)/threads/.installed
	cmake --fresh -G Ninja -S $(SRC)/llvm/llvm -B $(BUILD)/clangd $(LLVM_OPTIONS) $(LLVM_WASI_OPTIONS) \
	  -DLLVM_ENABLE_PROJECTS="clang;clang-tools-extra" -DLLVM_ENABLE_THREADS=ON -DCLANGD_TIDY_CHECKS=OFF
	rm -f $(BUILD)/clangd/bin/clangd
	$(NICE) ninja -C $(BUILD)/clangd -j $(JOBS) clangd
	cp -L $(BUILD)/clangd/bin/clangd $@

THREADS := wasm32-wasip1-threads
THREADS_CC := $(WASI_CC) --target=$(THREADS) -pthread
PYTHON := $(BUILD)/python
PYTHON_HOST := $(BUILD)/python-host
PYTHON_LIBS := $(BUILD)/python-libs
SQLITE_OPTIONS := THREADSAFE=1 OMIT_WAL MAX_MMAP_SIZE=0 ENABLE_FTS3 ENABLE_FTS4 ENABLE_FTS5 ENABLE_RTREE \
  ENABLE_COLUMN_METADATA ENABLE_DBSTAT_VTAB ENABLE_MATH_FUNCTIONS ENABLE_UNLOCK_NOTIFY SECURE_DELETE
XZ_OPTIONS := --host=wasm32-wasi --disable-shared --enable-threads=no --disable-nls --disable-doc --disable-scripts \
  --disable-xz --disable-xzdec --disable-lzmadec --disable-lzmainfo --disable-lzma-links
zlib_LIBRARY := libz.a
zlib_SOURCES := *.c
zlib_FLAGS := -DHAVE_UNISTD_H
bzip2_LIBRARY := libbz2.a
bzip2_SOURCES := blocksort.c bzlib.c compress.c crctable.c decompress.c huffman.c randtable.c
zstd_LIBRARY := libzstd.a
zstd_SOURCES := lib/common/*.c lib/compress/*.c lib/decompress/*.c lib/dictBuilder/*.c
sqlite_LIBRARY := libsqlite3.a
sqlite_SOURCES := sqlite3.c
sqlite_FLAGS := $(SQLITE_OPTIONS:%=-DSQLITE_%)

python: $(OUT)/bin/python3

$(PYTHON_LIBS)/%.built: $(SRC)/%/.fetched $(POSIX)/threads/.installed
	rm -rf $(PYTHON_LIBS)/$*
	mkdir -p $(PYTHON_LIBS)/$*
	cd $(PYTHON_LIBS)/$*
	$(NICE) $(THREADS_CC) -O2 $($*_FLAGS) -c $(addprefix $(SRC)/$*/,$($*_SOURCES))
	$(SRC)/wasi-sdk/bin/llvm-ar rcs $($*_LIBRARY) *.o
	touch $@

$(PYTHON_LIBS)/xz.built: $(SRC)/xz/.fetched $(POSIX)/threads/.installed
	rm -rf $(PYTHON_LIBS)/xz
	mkdir -p $(PYTHON_LIBS)/xz
	cd $(PYTHON_LIBS)/xz
	$(SRC)/xz/configure $(XZ_OPTIONS) \
	  CC="$(THREADS_CC)" AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib
	$(NICE) $(MAKE) -j $(JOBS)
	cp src/liblzma/.libs/liblzma.a .
	touch $@

$(PYTHON_HOST)/python: $(SRC)/python/.fetched
	mkdir -p $(@D)
	cd $(@D)
	$(SRC)/python/configure --without-ensurepip --disable-test-modules
	$(NICE) $(MAKE) -j $(JOBS)
	touch $@

$(PYTHON)/.configured: $(SRC)/python/.fetched $(PYTHON_HOST)/python $(foreach lib,zlib bzip2 xz zstd sqlite,$(PYTHON_LIBS)/$(lib).built)
	mkdir -p $(PYTHON)
	cd $(PYTHON)
	PKG_CONFIG=false MODULE_BUILDTYPE=static \
	ac_cv_file__dev_ptmx=yes ac_cv_file__dev_ptc=no ac_cv_buggy_getaddrinfo=no ac_cv_aligned_required=no ac_cv_broken_sem_getvalue=no \
	ac_cv_func_eventfd=no ac_cv_disable_int_conversion=yes \
	ZLIB_CFLAGS="-I$(SRC)/zlib" ZLIB_LIBS="$(PYTHON_LIBS)/zlib/libz.a" \
	BZIP2_CFLAGS="-I$(SRC)/bzip2" BZIP2_LIBS="$(PYTHON_LIBS)/bzip2/libbz2.a" \
	LIBLZMA_CFLAGS="-I$(SRC)/xz/src/liblzma/api" LIBLZMA_LIBS="$(PYTHON_LIBS)/xz/liblzma.a" \
	LIBZSTD_CFLAGS="-I$(SRC)/zstd/lib" LIBZSTD_LIBS="$(PYTHON_LIBS)/zstd/libzstd.a" \
	LIBSQLITE3_CFLAGS="-I$(SRC)/sqlite" LIBSQLITE3_LIBS="-L$(PYTHON_LIBS)/sqlite -lsqlite3" \
	$(SRC)/python/configure --host=aarch64-alpine-linux-musl --build=x86_64-linux-gnu --with-build-python=$(PYTHON_HOST)/python \
	  --prefix=/usr --with-suffix= --without-ensurepip --without-mimalloc --disable-test-modules \
	  CFLAGS=-DTHREAD_STACK_SIZE=524288 \
	  CC="$(THREADS_CC)" AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib READELF=true \
	  LDFLAGS="-Wl,--import-memory,--export-memory,--initial-memory=41943040,--max-memory=4294967296 -Wl,-z,stack-size=2097152,--stack-first"
	touch $@

EXTENSIONS := $(BUILD)/python-extensions
PYTHON_EXTENSIONS := numpy
export WASI_SDK := $(SRC)/wasi-sdk
export PYTHON_BUILD := $(PYTHON)
export PYTHON_SOURCE := $(SRC)/python
export PYTHON_TOOLS := $(SRC)/cython
numpy_OPTIONS := -Dallow-noblas=true -Dblas=none -Dlapack=none -Ddisable-optimization=true

$(EXTENSIONS)/%.built: $(SRC)/%/.fetched $(SRC)/numpy/.fetched $(SRC)/cython/.fetched $(PYTHON)/.configured $(filter-out %.txt,$(wildcard deps/python/extensions/*))
	export PATH=$(CURDIR)/deps/python/extensions:$$PATH:$(SRC)/wasi-sdk/bin
	rm -rf $(EXTENSIONS)/$*
	mkdir -p $(EXTENSIONS)
	python3 $(SRC)/numpy/vendored-meson/meson/meson.py setup $(EXTENSIONS)/$* $(SRC)/$* --cross-file $(CURDIR)/deps/python/extensions/cross.ini --buildtype release $($*_OPTIONS)
	$(NICE) ninja -C $(EXTENSIONS)/$* -j $(JOBS)
	touch $@

PYTHON_WRAPPED := _Py_read _Py_write _PyImport_FindSharedFuncptr
PYTHON_FROZEN := $(wildcard deps/python/modules/*.py) $(addprefix $(SRC)/numpy/numpy/_core/,_type_aliases.py arrayprint.py)

$(OUT)/bin/python3: $(PYTHON)/.configured deps/python/modules.c deps/python/float-status.c deps/python/extensions/modules.txt $(wildcard deps/python/modules/*.py) $(PYTHON_EXTENSIONS:%=$(EXTENSIONS)/%.built)
	mkdir -p $(@D)
	cd $(PYTHON)
	for source in $(abspath $(PYTHON_FROZEN)); do
	  name=$$(basename $$source .py)
	  $(PYTHON_HOST)/python $(SRC)/python/Programs/_freeze_module.py $$name $$source module_$${name#_}.h
	done
	archives=()
	while read -r package module; do
	  echo "EXTENSION(\"$$package\", \"$$module\", $${module##*/})"
	  archives+=($(EXTENSIONS)/$${package%-*}/$$module.*.so)
	done < $(CURDIR)/deps/python/extensions/modules.txt > extensions.h
	for name in modules float-status; do
	  $(THREADS_CC) -O2 -I. -I$(SRC)/python/Include -c $(CURDIR)/deps/python/$$name.c -o $$name.o
	done
	$(NICE) $(MAKE) -j $(JOBS) LINKFORSHARED="modules.o float-status.o $${archives[*]} \
	  -fwasm-exceptions -lc++ -lc++abi -lunwind -lc-printscan-long-double -Wl,-z,muldefs $(PYTHON_WRAPPED:%=-Wl,--wrap=%)" \
	  -W $(SRC)/python/Programs/python.c python
	$(SRC)/wasi-sdk/bin/llvm-strip python -o $@
	for name in python python3.14; do ln -sf python3 $(OUT)/bin/$$name; done
	mkdir -p $(OUT)/guest
	cut -d' ' -f1 $(CURDIR)/deps/python/extensions/modules.txt | sort -u > $(OUT)/guest/python-packages

APK := $(BUILD)/apk
APK_SOURCES = $(filter-out %/crypto_openssl.c %/io_url_wget.c %/template.c %/apk-static.c,$(wildcard $(SRC)/apk/src/*.c)) \
  $(addprefix $(SRC)/apk/,libfetch/common.c libfetch/fetch.c libfetch/http.c portability/qsort_r.c) $(CURDIR)/deps/apk/linux.c \
  $(filter-out %/net_sockets.c %/timing.c %/entropy.c %/entropy_poll.c,$(wildcard $(SRC)/mbedtls/library/*.c)) \
  $(wildcard $(addprefix $(SRC)/zlib/,adler32.c compress.c crc32.c deflate.c inf*.c trees.c uncompr.c zutil.c) $(addprefix $(SRC)/zstd/lib/,common/*.c compress/*.c decompress/*.c))
APK_FLAGS = -O2 -std=gnu11 -w -D_GNU_SOURCE -D_WASI_EMULATED_MMAN -include linux_functions.h \
  -DAPK_VERSION=\"3.0.15\" -DAPK_CONFIG_ARCH=\"aarch64\" -DHAVE_ZSTD -DZSTD_DISABLE_ASM -DHAVE_UNISTD_H \
  $(addprefix -DNEED_,GETRANDOM MEMFD_CREATE MKNODAT QSORT_R UNSHARE) -DMBEDTLS_CONFIG_FILE=\"$(CURDIR)/deps/apk/mbedtls.h\" \
  $(addprefix -I,$(APK) deps/apk/include posix $(SRC)/mbedtls/include $(addprefix $(SRC)/apk/,portability libfetch src) $(SRC)/zlib $(SRC)/zstd/lib)
APK_WRAPPED := fchownat mkdirat mknodat

apk: $(OUT)/programs/apk

$(APK)/lua: $(SRC)/lua/.fetched
	mkdir -p $(@D)
	$(CC) -O2 -DLUA_USE_POSIX -o $@ $(filter-out %/luac.c,$(wildcard $(SRC)/lua/src/*.c)) -lm

$(APK)/help.h: $(SRC)/apk/.fetched $(APK)/lua
	LUA_PATH="$(SRC)/apk/src/?.lua" $(APK)/lua $(SRC)/apk/src/genhelp.lua $(SRC)/apk/doc/apk*.8.scd > $@

$(OUT)/programs/apk: $(foreach name,apk mbedtls zlib zstd,$(SRC)/$(name)/.fetched) $(APK)/help.h $(POSIX)/.installed $(shell find deps/apk -type f)
	mkdir -p $(APK)/objects $(@D)
	objects=()
	for source in $(APK_SOURCES); do
	  object=$(APK)/objects/$$(basename $$(dirname $$source))-$$(basename $$source .c).o
	  objects+=($$object)
	  while (( $$(jobs -rp | wc -l) >= $(JOBS) )); do wait -n; done
	  $(NICE) $(WASI_CC) $(APK_FLAGS) -c $$source -o $$object &
	done
	wait
	$(WASI_CC) -O2 -Wl,--strip-all,-z,stack-size=1048576,--stack-first $(APK_WRAPPED:%=-Wl,--wrap=%) -o $@ $${objects[@]} -lwasi-emulated-mman

BUSYBOX := $(SRC)/busybox
BUSYBOX_FLAGS = -I$(CURDIR)/deps/busybox/include -I$(CURDIR)/posix -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_PROCESS_CLOCKS -Wno-everything
BUSYBOX_LINK = $(WASI_CC) -O2 -Wl,--strip-all,-z,stack-size=1048576,--stack-first,--undefined=__main_argc_argv -o $$@ linux.o $$(core-y) $$(libs-y) \
  -lwasi-emulated-mman -lwasi-emulated-process-clocks

busybox: $(OUT)/bin/busybox-wasm

$(OUT)/bin/busybox-wasm: $(BUSYBOX)/.fetched $(POSIX)/.installed $(shell find deps/busybox -type f)
	mkdir -p $(@D)
	$(MAKE) -C $(BUSYBOX) allnoconfig
	grep -vwF -e CONFIG_SH_IS_ASH -e "$$(cut -d = -f 1 deps/busybox/config)" $(BUSYBOX)/.config > $(BUSYBOX)/defaults
	cat $(BUSYBOX)/defaults deps/busybox/config > $(BUSYBOX)/.config
	(yes n || true) | head -n 1000 | $(MAKE) -C $(BUSYBOX) oldconfig
	$(WASI_CC) -O2 -c deps/busybox/linux.c -o $(BUSYBOX)/linux.o
	$(NICE) $(MAKE) -C $(BUSYBOX) -j $(JOBS) SKIP_STRIP=y HOSTCC=cc CC=$(WASI_CC) LD=$(SRC)/wasi-sdk/bin/wasm-ld \
	  AR=$(SRC)/wasi-sdk/bin/llvm-ar NM=$(SRC)/wasi-sdk/bin/llvm-nm CFLAGS='$(BUSYBOX_FLAGS)' cmd_busybox__='$(BUSYBOX_LINK)' busybox_unstripped
	cp $(BUSYBOX)/busybox_unstripped $@

OCAML_TOOLS := ocamlc ocamldep ocamllex ocamlmklib ocamlobjinfo ocamlopt
WASI_WRAPPED := args_get args_sizes_get clock_res_get clock_time_get environ_get environ_sizes_get \
  fd_fdstat_get fd_pread fd_pwrite fd_read fd_seek fd_write random_get
OCAML_PREFIX = $(shell opam var prefix --switch=$(OCAML_SWITCH))
EMSCRIPTEN_ENV = PATH="$(OCAML_PREFIX)/bin:$(EMSDK):$(EMSDK)/upstream/emscripten:$$PATH" EMSDK=$(EMSDK) \
  OPAMSWITCH=$(OCAML_SWITCH) OPAM_SWITCH_PREFIX=$(OCAML_PREFIX) CAML_LD_LIBRARY_PATH=$(OCAML_PREFIX)/lib/stublibs \
  OCAML_EMCC_JOBS=$(JOBS)

OCAML_LINK_FLAGS := -sPURE_WASI=1 -sMAXIMUM_MEMORY=4GB $(WASI_WRAPPED:%=-Wl,--wrap=__wasi_%)

ocaml: $(OCAML_TOOLS:%=$(OUT)/bin/%.opt) $(OUT)/bin/ocamllsp $(OUT)/bin/dune $(OUT)/bin/ocamlformat

$(BUILD)/ocaml/emscripten.o: posix/emscripten.c posix/linux.h
	mkdir -p $(@D)
	$(EMSCRIPTEN_ENV) emcc -m64 -O2 -Wall -c $< -o $@

$(OCAML_TOOLS:%=$(OUT)/bin/%.opt): $(OUT)/bin/%.opt: $(SRC)/ocaml/.fetched $(BUILD)/ocaml/emscripten.o
	mkdir -p $(@D)
	$(EMSCRIPTEN_ENV) $(NICE) ocaml-emcc --target wasm64 link $(SRC)/ocaml/bin/$*.byte -o $(BUILD)/ocaml/$*.wasm \
	  -l $(BUILD)/ocaml/emscripten.o -- $(OCAML_LINK_FLAGS)
	cp $(BUILD)/ocaml/$*.wasm $@
	ln -sf $*.opt $(OUT)/bin/$*

$(BUILD)/ocaml/ocaml-spawn.o: posix/ocaml-spawn.c
	mkdir -p $(@D)
	$(EMSCRIPTEN_ENV) emcc $$($(EMSCRIPTEN_ENV) ocaml-emcc --target wasm64 env --cflags) -c $< -o $@

$(OUT)/bin/ocamllsp: $(SRC)/ocaml-lsp-server/.fetched $(wildcard deps/ocaml-lsp-server/lev/*) $(BUILD)/ocaml/emscripten.o $(BUILD)/ocaml/ocaml-spawn.o
	cp deps/ocaml-lsp-server/lev/* $(SRC)/ocaml-lsp-server/submodules/lev/lev/src/
	cd $(SRC)/ocaml-lsp-server
	$(EMSCRIPTEN_ENV) $(NICE) ocaml-emcc --target wasm64 build $(BUILD)/ocaml/ocamllsp.wasm --exe ocaml-lsp-server/bin/main \
	  -l $(BUILD)/ocaml/emscripten.o -l $(BUILD)/ocaml/ocaml-spawn.o -- $(OCAML_LINK_FLAGS) -Wl,--wrap=spawn_unix_byte
	cp $(BUILD)/ocaml/ocamllsp.wasm $@

$(OUT)/bin/dune: $(SRC)/dune/.fetched $(BUILD)/ocaml/emscripten.o $(BUILD)/ocaml/ocaml-spawn.o
	cd $(SRC)/dune
	$(EMSCRIPTEN_ENV) $(NICE) ocaml-emcc --target wasm64 build $(BUILD)/ocaml/dune.wasm --exe bin/main \
	  -l $(BUILD)/ocaml/emscripten.o -l $(BUILD)/ocaml/ocaml-spawn.o -- $(OCAML_LINK_FLAGS) -Wl,--wrap=spawn_unix_byte
	cp $(BUILD)/ocaml/dune.wasm $@

$(OUT)/bin/ocamlformat: $(SRC)/ocamlformat/.fetched $(BUILD)/ocaml/emscripten.o
	cd $(SRC)/ocamlformat
	$(EMSCRIPTEN_ENV) $(NICE) ocaml-emcc --target wasm64 build $(BUILD)/ocaml/ocamlformat.wasm --exe bin/ocamlformat/ocamlformat \
	  -l $(BUILD)/ocaml/emscripten.o -- $(OCAML_LINK_FLAGS)
	cp $(BUILD)/ocaml/ocamlformat.wasm $@

GO_ROOT := $(OUT)/go
GO_TOOLS := asm cgo compile cover fix link preprofile vet
GO_HOST_TOOLS := asm compile link
GO_ENV = PATH="$(SRC)/go/bin:$$PATH" GOROOT=$(SRC)/go GOTOOLCHAIN=local GOFLAGS=-p=$(JOBS) GOPATH=$(BUILD)/go/path

go: $(GO_ROOT)/.built $(OUT)/bin/gopls

$(SRC)/go/.ported: $(SRC)/go/.fetched deps/go/copy-arm64.sh deps/go/x-sys.sh $(wildcard deps/go/x-sys/*)
	deps/go/copy-arm64.sh $(SRC)/go
	deps/go/x-sys.sh $(SRC)/go/src/cmd/vendor/golang.org/x/sys
	cd $(SRC)/go/src
	export GOCACHE=$(BUILD)/go/host-cache
	$(GO_ENV) $(NICE) go build -o $(BUILD)/go/go cmd/go
	for tool in $(GO_HOST_TOOLS); do $(GO_ENV) $(NICE) go build -o $(BUILD)/go/$$tool cmd/$$tool; done
	cd $(BUILD)/go
	cp go $(SRC)/go/bin
	cp $(GO_HOST_TOOLS) $(SRC)/go/pkg/tool/linux_amd64
	touch $@

$(GO_ROOT)/.built: $(SRC)/go/.ported
	mkdir -p $(GO_ROOT)/bin $(GO_ROOT)/pkg/tool/linux_wasm
	cd $(SRC)/go
	export GOCACHE=$(BUILD)/go/cache GOOS=linux GOARCH=wasm
	for tool in go gofmt; do $(GO_ENV) $(NICE) go build -trimpath -ldflags='-s -w' -o $(GO_ROOT)/bin/$$tool cmd/$$tool; done
	for tool in $(GO_TOOLS); do $(GO_ENV) $(NICE) go build -trimpath -ldflags='-s -w' -o $(GO_ROOT)/pkg/tool/linux_wasm/$$tool cmd/$$tool; done
	rsync -a --delete --exclude='*_test.go' --exclude=testdata --exclude=/src/cmd src lib VERSION $(GO_ROOT)
	rsync -a pkg/include $(GO_ROOT)/pkg
	sed 's/^GOTOOLCHAIN=.*/GOTOOLCHAIN=local/' go.env > $(GO_ROOT)/go.env
	ln -sf ../go/bin/{go,gofmt} $(OUT)/bin
	touch $@

$(OUT)/bin/gopls: $(SRC)/go/.ported $(wildcard deps/gopls/*)
	mkdir -p $(SRC)/gopls
	cp deps/gopls/* $(SRC)/gopls
	export GOCACHE=$(BUILD)/go/cache
	cd $(SRC)/gopls
	$(GO_ENV) go mod vendor
	$(CURDIR)/deps/go/x-sys.sh vendor/golang.org/x/sys
	$(GO_ENV) GOOS=linux GOARCH=wasm $(NICE) go build -trimpath -ldflags='-s -w' -o $@ golang.org/x/tools/gopls

image: $(OUT)/image.erofs

EROFS_TOOLS := $(UNKERNEL)/vendor/toolchain/erofs-utils/bin

$(EROFS_TOOLS)/mkfs.erofs: $(UNKERNEL)/.fetched $(SRC)/zig/.fetched
	PATH="$(SRC)/zig:$$PATH" $(NICE) $(UNKERNEL)/guest/tools/erofs-utils.sh
	touch $@

GUEST_CC = $(SRC)/zig/zig cc -target aarch64-linux-musl -mcpu=generic -static -O2 -s -Wall -Wextra

$(OUT)/guest/files: guest/files.c $(SRC)/zig/.fetched
	mkdir -p $(@D)
	$(GUEST_CC) -o $@ $<

$(OUT)/guest/wlandr: node_modules/wland/dist/wlandr-linux-arm64.br
	mkdir -p $(@D)
	node -e 'process.stdout.write(zlib.brotliDecompressSync(fs.readFileSync(process.argv[1])))' $< > $@
	chmod 755 $@

$(OUT)/guest/libgallium.so: vm/mesa.mjs $(SRC)/mesa/.fetched $(OUT)/bin/llvm $(OUT)/unkernel/kwwasi $(OUT)/unkernel/node/wasi.mjs
	mkdir -p $(BUILD)/mesa $(@D)
	$(NICE) node vm/mesa.mjs $(OUT) $(SRC)/mesa $(BUILD)/mesa $@

$(BUILD)/nil/bin/nix: vm/nix-answers.mjs vm/vm.mjs $(OUT)/unkernel/kwwasi $(OUT)/unkernel/node/wasi.mjs
	mkdir -p $(@D)
	$(NICE) node vm/nix-answers.mjs $(OUT) $@

$(OUT)/guest/nil: export RUSTUP_HOME := $(BUILD)/rust/rustup
$(OUT)/guest/nil: export CARGO_HOME := $(BUILD)/rust/cargo
$(OUT)/guest/nil: export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER := rust-lld
$(OUT)/guest/nil: export CARGO_PROFILE_RELEASE_STRIP := true
$(OUT)/guest/nil: $(SRC)/nil/.fetched $(BUILD)/nil/bin/nix
	mkdir -p $(@D)
	rustup toolchain install $(rust_VERSION) --profile minimal --target aarch64-unknown-linux-musl --no-self-update
	cd $(SRC)/nil
	PATH=$(BUILD)/nil/bin:$$PATH $(NICE) cargo +$(rust_VERSION) build --release --locked -p nil -j $(JOBS) --target aarch64-unknown-linux-musl --target-dir $(BUILD)/nil/target
	cp $(BUILD)/nil/target/aarch64-unknown-linux-musl/release/nil $@

$(OUT)/programs.json: vm/stubs.mjs vm/stub.mjs $(OUT)/bin/llvm $(OUT)/bin/clangd $(OCAML_TOOLS:%=$(OUT)/bin/%.opt) $(OUT)/bin/ocamllsp $(OUT)/bin/dune $(OUT)/bin/ocamlformat $(OUT)/bin/python3 $(GO_ROOT)/.built $(OUT)/bin/gopls $(OUT)/bin/busybox-wasm
	$(NICE) node vm/stubs.mjs $(OUT)

$(OUT)/programs/%: guest/programs/%.c $(SRC)/zig/.fetched
	mkdir -p $(@D)
	$(GUEST_CC) -o $@ $<

$(BUILD)/image.tar: vm/image.mjs vm/vm.mjs guest/profile.sh guest/apk guest/patch-pip.sh guest/nix guest/nix.conf $(OUT)/guest/files $(OUT)/guest/wlandr $(OUT)/guest/libgallium.so $(OUT)/guest/nil $(OUT)/unkernel/kwwasi $(OUT)/unkernel/node/wasi.mjs $(OUT)/programs.json
	$(NICE) node vm/image.mjs $(OUT) guest $@

$(OUT)/image.erofs: $(BUILD)/image.tar vm/pack.mjs vm/stub.mjs tests/lsp.mjs web/src/example.js web/src/servers.js $(EROFS_TOOLS)/mkfs.erofs
	$(NICE) node vm/pack.mjs $(OUT) $(UNKERNEL) $< $@

VITE := env OUT=$(OUT) SRC=$(SRC) node_modules/.bin/vite

site: $(OUT)/site/index.html

PROGRAMS := $(OUT)/programs.json $(OUT)/programs/apk $(patsubst guest/programs/%.c,$(OUT)/programs/%,$(wildcard guest/programs/*.c))
GIT_EXTENSION := $(OUT)/extensions/git/package.json
$(GIT_EXTENSION): $(SRC)/vscode/.fetched deps/vscode/git.mjs deps/vscode/extension.mjs $(wildcard deps/vscode/replaced/*)
	node deps/vscode/git.mjs $(SRC)/vscode $(@D)
TYPESCRIPT_EXTENSION := $(OUT)/extensions/typescript-language-features/package.json
$(TYPESCRIPT_EXTENSION): $(SRC)/vscode/.fetched deps/vscode/typescript.mjs deps/vscode/extension.mjs $(wildcard deps/vscode/replaced/*) pnpm-lock.yaml
	node deps/vscode/typescript.mjs $(SRC)/vscode node_modules/typescript $(OUT)/extensions
GITHUB_EXTENSION := $(OUT)/extensions/github/package.json
$(GITHUB_EXTENSION): $(SRC)/vscode/.fetched deps/vscode/github.mjs deps/vscode/extension.mjs $(wildcard deps/vscode/replaced/*)
	node deps/vscode/github.mjs $(SRC)/vscode $(OUT)/extensions
DEBUGGERS := $(OUT)/extensions/debuggers/package.json
$(DEBUGGERS): $(wildcard extensions/debuggers/*)
	mkdir -p $(@D)
	cp $^ $(@D)
VSCODE_EXTENSIONS := $(DEBUGGERS) $(GIT_EXTENSION) $(TYPESCRIPT_EXTENSION) $(GITHUB_EXTENSION)

$(OUT)/site/index.html: web/index.html web/ports.html web/vite.config.mjs web/files.mjs web/proxied-hosts.json $(shell find web/src -type f) vm/stub.mjs pnpm-lock.yaml $(VSCODE_EXTENSIONS) $(PROGRAMS) $(SRC)/ocaml-platform/.fetched $(SRC)/nix-ide/.fetched $(OUT)/unkernel/node/wasi.mjs $(OUT)/unpack/unpack.wasm
	$(NICE) $(VITE) build -c web/vite.config.mjs

dev: image $(SRC)/ocaml-platform/.fetched $(SRC)/nix-ide/.fetched $(VSCODE_EXTENSIONS) $(PROGRAMS)
	$(VITE) -c web/vite.config.mjs

preview: image site
	$(VITE) preview -c web/vite.config.mjs

test: all $(BUILD)/tests/posix $(BUILD)/tests/posix-threads $(SRC)/lua/.fetched
	node tests/command-check.mjs
	node tests/posix.mjs $(OUT) $(BUILD)/tests
	node tests/apk.mjs $(OUT)
	node tests/busybox.mjs $(OUT)
	node tests/clang.mjs $(OUT) $(SRC)
	node tests/clangd.mjs $(OUT)
	node tests/build.mjs $(OUT) $(SRC)
	node tests/ocaml.mjs $(OUT)
	node tests/ocamllsp.mjs $(OUT)
	node tests/python.mjs $(OUT)
	node tests/go.mjs $(OUT)
	node tests/gopls.mjs $(OUT)
	OUT=$(OUT) SRC=$(SRC) node tests/ide.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/extensions.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/git.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/github.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/node.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/projects.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/space.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/typescript.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/debug.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/debug-go.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/debug-node.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/languages.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/live.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/machine.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/nix.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/ports.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/screen.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/share.mjs
	node tests/network.mjs $(OUT)

bench: all $(SRC)/lua/.fetched $(SRC)/sqlite/.fetched
	node bench/clang.mjs $(OUT) $(SRC)

bench-browser: all $(SRC)/lua/.fetched $(SRC)/sqlite/.fetched
	node bench/browser.mjs $(OUT) $(SRC)

bench-download: all
	OUT=$(OUT) SRC=$(SRC) node bench/download.mjs $(OUT)

CONTAINER ?= localhost:5000/client-ide
COOLIFY_APP ?=
TAG = $(shell git rev-parse --short HEAD)

container: image site
	node_modules/.bin/esbuild server/server.mjs --bundle --platform=node --format=cjs --log-level=warning --outfile=$(OUT)/server/server.cjs
	docker build --build-context out=$(OUT) --build-context web=web -t $(CONTAINER):$(TAG) deploy

deploy: container
	docker push $(CONTAINER):$(TAG)
	coolify app update $(COOLIFY_APP) --docker-tag $(TAG)
	coolify deploy uuid $(COOLIFY_APP)
