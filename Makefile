SHELL := /bin/bash
.ONESHELL:
.SHELLFLAGS := -eu -o pipefail -c
.DELETE_ON_ERROR:
.PHONY: all llvm test bench bench-browser

all: llvm

-include config.mk

BUILD ?= $(CURDIR)/_build
OUT ?= $(BUILD)/out
JOBS ?= $(shell echo $$(( ($$(nproc) + 1) / 2 )))
NICE ?= nice -n 19 ionice -c 3
EXTRA_PATH ?=
export PATH := $(if $(EXTRA_PATH),$(EXTRA_PATH):)$(PATH)

SRC := $(BUILD)/src
DL := $(BUILD)/dl

wasi-sdk_URL := https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-35/wasi-sdk-35.0-x86_64-linux.tar.gz
wasi-sdk_SHA := 92848e3c1e3ba924d88489232ab916af7e7ff143ae9dd5f0e437ee0ba4e88d72

llvm_VERSION := 22.1.3
llvm_URL := https://github.com/llvm/llvm-project/releases/download/llvmorg-$(llvm_VERSION)/llvm-project-$(llvm_VERSION).src.tar.xz
llvm_SHA := 2488c33a959eafba1c44f253e5bbe7ac958eb53fa626298a3a5f4b87373767cd

lua_URL := https://www.lua.org/ftp/lua-5.4.9.tar.gz
lua_SHA := 2335b6c582a52654f94612bf10d2f4672805d05329aa6568b1d8cd9e5c6fb8e6

sqlite_URL := https://sqlite.org/2026/sqlite-autoconf-3550000.tar.gz
sqlite_SHA := 1d9c4569215c99f8e8e1c4a8aa405a89105de45bb1ce010a6bfba9dfa74049e8

$(SRC)/%/.fetched:
	mkdir -p $(DL) $(SRC)/$*
	archive=$(DL)/$(notdir $($*_URL))
	[ -f $$archive ] || curl -fL -o $$archive $($*_URL)
	echo "$($*_SHA)  $$archive" | sha256sum -c
	$(NICE) tar xf $$archive -C $(SRC)/$* --strip-components=1
	for p in $(sort $(wildcard $(CURDIR)/deps/$*/patches/*.patch)); do patch -d $(SRC)/$* -p1 < $$p; done
	touch $@

TBLGEN := $(BUILD)/llvm-tblgen
LLVM_OPTIONS := -Wno-dev -DCMAKE_BUILD_TYPE=Release -DLLVM_TARGETS_TO_BUILD="AArch64;WebAssembly" \
  -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_BENCHMARKS=OFF -DLLVM_INCLUDE_EXAMPLES=OFF \
  -DLLVM_ENABLE_ZLIB=OFF -DLLVM_ENABLE_ZSTD=OFF -DLLVM_ENABLE_LIBXML2=OFF
WASI_DEFINES := -D_WASI_EMULATED_MMAN
WASI_LINK_FLAGS := -lwasi-emulated-mman \
  -Wl,--max-memory=4294967296 -Wl,-z,stack-size=8388608,--stack-first,--strip-all

llvm: $(OUT)/bin/clang $(OUT)/bin/lld

$(TBLGEN)/bin/clang-tblgen: $(SRC)/llvm/.fetched
	cmake --fresh -G Ninja -S $(SRC)/llvm/llvm -B $(TBLGEN) $(LLVM_OPTIONS) -DLLVM_ENABLE_PROJECTS=clang
	$(NICE) ninja -C $(TBLGEN) -j $(JOBS) llvm-tblgen clang-tblgen llvm-min-tblgen
	touch $@

$(OUT)/bin/clang $(OUT)/bin/lld &: $(TBLGEN)/bin/clang-tblgen $(SRC)/wasi-sdk/.fetched
	cmake --fresh -G Ninja -S $(SRC)/llvm/llvm -B $(BUILD)/llvm $(LLVM_OPTIONS) -DLLVM_ENABLE_PROJECTS="clang;lld" \
	  -DCMAKE_TOOLCHAIN_FILE=$(SRC)/wasi-sdk/share/cmake/wasi-sdk-p1.cmake \
	  -DCMAKE_C_FLAGS="$(WASI_DEFINES)" -DCMAKE_CXX_FLAGS="$(WASI_DEFINES)" \
	  -DCMAKE_EXE_LINKER_FLAGS="$(WASI_LINK_FLAGS)" \
	  -DLLVM_DEFAULT_TARGET_TRIPLE=aarch64-alpine-linux-musl -DLLVM_HOST_TRIPLE=aarch64-alpine-linux-musl \
	  -DLLVM_NATIVE_TOOL_DIR=$(TBLGEN)/bin -DCMAKE_DISABLE_PRECOMPILE_HEADERS=ON \
	  -DLLVM_ENABLE_THREADS=OFF -DLLVM_ENABLE_PIC=OFF -DLLVM_BUILD_STATIC=ON -DLLVM_ENABLE_CRASH_OVERRIDES=OFF \
	  -DCLANG_CONFIG_FILE_SYSTEM_DIR=/etc/clang22 \
	  -DLLVM_ENABLE_BACKTRACES=OFF -DLLVM_INCLUDE_UTILS=OFF -DLLVM_INCLUDE_DOCS=OFF \
	  -DCLANG_ENABLE_STATIC_ANALYZER=OFF -DCLANG_INCLUDE_TESTS=OFF -DCLANG_INCLUDE_DOCS=OFF -DCLANG_PLUGIN_SUPPORT=OFF
	$(NICE) ninja -C $(BUILD)/llvm -j $(JOBS) clang lld clang-resource-headers
	mkdir -p $(OUT)/bin $(OUT)/lib/clang
	cp -L $(BUILD)/llvm/bin/clang $(OUT)/bin/clang
	ln -sf clang $(OUT)/bin/clang++
	cp -L $(BUILD)/llvm/bin/lld $(OUT)/bin/lld
	cp -r $(BUILD)/llvm/lib/clang/22 $(OUT)/lib/clang/

test: llvm $(SRC)/lua/.fetched
	node tests/clang.mjs $(OUT) $(SRC)

bench: llvm $(SRC)/lua/.fetched $(SRC)/sqlite/.fetched
	node bench/clang.mjs $(OUT) $(SRC)

bench-browser: llvm $(SRC)/lua/.fetched $(SRC)/sqlite/.fetched
	node bench/browser.mjs $(OUT) $(SRC)
