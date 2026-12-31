SHELL := /bin/bash
.ONESHELL:
.SHELLFLAGS := -eu -o pipefail -c
.DELETE_ON_ERROR:
.PHONY: all unkernel llvm ocaml python go rust zig php ruby curl git apk busybox make gcc cmake sqlite image site dev preview test bench bench-browser bench-download container deploy

all: unkernel llvm ocaml python go rust zig php ruby curl git apk busybox make gcc cmake sqlite image site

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

zig-compiler_URL := https://ziglang.org/download/0.16.0/zig-0.16.0.tar.xz
zig-compiler_SHA := 43186959edc87d5c7a1be7b7d2a25efffd22ce5807c7af99067f86f99641bfdf

zls_URL := https://github.com/zigtools/zls/archive/refs/tags/0.16.1.tar.gz
zls_SHA := 5cf982551d492780be9e33da860094286ee87a08145e08d5f3dd69a204772ba8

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

pandas_URL := https://files.pythonhosted.org/packages/f8/87/4341c6252d1c47b08768c3d25ac487362bf403f0313ddae4a2a26c9b1b4c/pandas-3.0.3.tar.gz
pandas_SHA := 696a4a00a2a2a35d4e5deb3fc946641b96c944f02230e4f76137fe35d806c4fc

cython_URL := https://files.pythonhosted.org/packages/ff/fa/d3c15189f7c52aaefbaea76fb012119b04b9013f4bf446cb4eb4c26c4e6b/cython-3.2.4-py3-none-any.whl
cython_SHA := 732fc93bc33ae4b14f6afaca663b916c2fdd5dcbfad7114e17fb2434eeaea45c

meson_URL := https://files.pythonhosted.org/packages/d7/ab/115470e7c6dcce024e43e2e00986864c56e48c59554bb19f4b02ed72814c/meson-1.9.2-py3-none-any.whl
meson_SHA := 1a284dc1912929098a6462401af58dc49ae3f324e94814a38a8f1020cee07cba

pybind11_URL := https://files.pythonhosted.org/packages/d2/c1/72b9622fcb32ff98b054f724e213c7f70d6898baa714f4516288456ceaba/pybind11-2.13.6.tar.gz
pybind11_SHA := ba6af10348c12b24e92fa086b39cfba0eff619b61ac77c406167d813b096d39a

cppy_URL := https://files.pythonhosted.org/packages/45/ed/b35645a1b285bce356f30cc0fe77a042375c385660ccd61e0cdc4c1f7c44/cppy-1.3.1.tar.gz
cppy_SHA := 55b5307c11874f242ea135396f398cb67a5bbde4fab3e3c3294ea5fce43a6d68

openblas_URL := https://github.com/OpenMathLib/OpenBLAS/releases/download/v0.3.34/OpenBLAS-0.3.34.tar.gz
openblas_SHA := cd7e129868320cc2d033afa920e31202dfe0b8066a5b66661900ccc0f197dfed

scipy_URL := https://files.pythonhosted.org/packages/7e/74/66de6258867beb2ef08f35f9f2ac017a52cacd5081714d239ff1a442d458/scipy-1.18.1.tar.gz
scipy_SHA := 52c4b7422442aba924d03ad4019852b08a92e64ea187b933135687bfe2747307

scikit_learn_URL := https://files.pythonhosted.org/packages/6a/da/b51443e5b14fa8958d7b48adf27efd7f81b6086a30531ba38b04d03d36ef/scikit_learn-1.10.0.tar.gz
scikit_learn_SHA := e69db5781da26e02a7b626538ca35738036431239ca29b45ce7c37a9bdc2c219

host_numpy_URL := https://files.pythonhosted.org/packages/a5/9d/3584b9984ca4c047aea75214ce1a4c4c73d849bd71b604264b7f5653f8a8/numpy-2.4.6-cp313-cp313-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl
host_numpy_SHA := a7830bab239b79cda9c08c2da014761cafb48da6150e1da17ac06283f43b6089

pythran_URL := https://files.pythonhosted.org/packages/2d/25/d608f4a0a4bc3dfad40af2cdb5b92d16b907c3e0a29ff0ab6003740c63ea/pythran-0.18.1-py3-none-any.whl
pythran_SHA := e1d811a5843d1881f8adcc3944fe3b84c7317ebf4530617829c19c9836f18b49

beniget_URL := https://files.pythonhosted.org/packages/44/e4/6e8731d4d10dd09942a6f5015b2148ae612bf13e49629f33f9fade3c8253/beniget-0.4.2.post1-py3-none-any.whl
beniget_SHA := e1b336e7b5f2ae201e6cc21f533486669f1b9eccba018dcff5969cd52f1c20ba

gast_URL := https://files.pythonhosted.org/packages/a3/61/8001b38461d751cd1a0c3a6ae84346796a5758123f3ed97a1b121dfbf4f3/gast-0.6.0-py3-none-any.whl
gast_SHA := 52b182313f7330389f72b069ba00f174cfe2a06411099547288839c6cbafbd54

ply_URL := https://files.pythonhosted.org/packages/a3/58/35da89ee790598a0700ea49b2a66594140f44dec458c07e8e3d4979137fc/ply-3.11-py2.py3-none-any.whl
ply_SHA := 096f9b8350b65ebd2fd1346b12452efe5b9607f7482813ffca50c22722a807ce

contourpy_URL := https://files.pythonhosted.org/packages/58/01/1253e6698a07380cd31a736d248a3f2a50a7c88779a1813da27503cadc2a/contourpy-1.3.3.tar.gz
contourpy_SHA := 083e12155b210502d0bca491432bb04d56dc3432f95a979b429f2848c3dbe880

kiwisolver_URL := https://files.pythonhosted.org/packages/d0/67/9c61eccb13f0bdca9307614e782fec49ffdde0f7a2314935d489fa93cd9c/kiwisolver-1.5.0.tar.gz
kiwisolver_SHA := d4193f3d9dc3f6f79aaed0e5637f45d98850ebf01f7ca20e69457f3e8946b66a

matplotlib_URL := https://files.pythonhosted.org/packages/a0/59/c3e6453a9676ffba145309a73c462bb407f4400de7de3f2b41af70720a3c/matplotlib-3.10.6.tar.gz
matplotlib_SHA := ec01b645840dd1996df21ee37f208cd8ba57644779fa20464010638013d3203c

pillow_URL := https://files.pythonhosted.org/packages/8c/21/c2bcdd5906101a30244eaffc1b6e6ce71a31bd0742a01eb89e660ebfac2d/pillow-12.2.0.tar.gz
pillow_SHA := a830b1a40919539d07806aa58e1b114df53ddd43213d9c8b75847eee6c0182b5

pydantic_core_URL := https://files.pythonhosted.org/packages/fb/63/0ceb815a7762576027ce388544c573d440574f95afb1302a2496b96db548/pydantic_core-2.50.5.tar.gz
pydantic_core_SHA := 1e740886083ff95530d694e6a3f09ed914bcf92a496d16acd307c6c3484fc36d

rpds_py_URL := https://files.pythonhosted.org/packages/df/04/a77c9b884034402146cfca306ee4d350f2d42551f21a4b8a31a51755f740/rpds_py-2026.12.2.tar.gz
rpds_py_SHA := 25ef24f80492d603a231817ccbbb31c89807cc871b4cc092f326eb16d2682f81

jiter_URL := https://files.pythonhosted.org/packages/9a/20/8c1f26cf52b727ffa85be9d914f43ddc99c9480a92730590e558968ce637/jiter-0.21.0.tar.gz
jiter_SHA := 7c16b3907517644790b72a5c1616096caf355a018ef4431273b15493ce0b1eb8

freetype_URL := https://downloads.sourceforge.net/project/freetype/freetype2/2.14.1/freetype-2.14.1.tar.xz
freetype_SHA := 32427e8c471ac095853212a37aef816c60b42052d4d9e48230bab3bdf2936ccc

jpeg_URL := https://github.com/libjpeg-turbo/libjpeg-turbo/releases/download/3.1.2/libjpeg-turbo-3.1.2.tar.gz
jpeg_SHA := 8f0012234b464ce50890c490f18194f913a7b1f4e6a03d6644179fa0f867d0cf

webp_URL := https://storage.googleapis.com/downloads.webmproject.org/releases/webp/libwebp-1.6.0.tar.gz
webp_SHA := e4ab7009bf0629fd11982d4c2aa83964cf244cffba7347ecd39019a9e38c4564

tcl_URL := https://prdownloads.sourceforge.net/tcl/tcl8.6.17-src.tar.gz
tcl_SHA := a3903371efcce8a405c5c245d029e9f6850258a60fa3761c4d58995610949b31

tk_URL := https://prdownloads.sourceforge.net/tcl/tk8.6.17-src.tar.gz
tk_SHA := e4982df6f969c08bf9dd858a6891059b4a3f50dc6c87c10abadbbe2fc4838946

xorgproto_URL := https://xorg.freedesktop.org/releases/individual/proto/xorgproto-2024.1.tar.xz
xorgproto_SHA := 372225fd40815b8423547f5d890c5debc72e88b91088fbfb13158c20495ccb59

xcb-proto_URL := https://xorg.freedesktop.org/releases/individual/proto/xcb-proto-1.17.0.tar.xz
xcb-proto_SHA := 2c1bacd2110f4799f74de6ebb714b94cf6f80fb112316b1219480fd22562148c

xtrans_URL := https://xorg.freedesktop.org/releases/individual/lib/xtrans-1.6.0.tar.xz
xtrans_SHA := faafea166bf2451a173d9d593352940ec6404145c5d1da5c213423ce4d359e92

libXau_URL := https://xorg.freedesktop.org/releases/individual/lib/libXau-1.0.12.tar.xz
libXau_SHA := 74d0e4dfa3d39ad8939e99bda37f5967aba528211076828464d2777d477fc0fb

libXdmcp_URL := https://xorg.freedesktop.org/releases/individual/lib/libXdmcp-1.1.5.tar.xz
libXdmcp_SHA := d8a5222828c3adab70adf69a5583f1d32eb5ece04304f7f8392b6a353aa2228c

libxcb_URL := https://xorg.freedesktop.org/releases/individual/lib/libxcb-1.17.0.tar.xz
libxcb_SHA := 599ebf9996710fea71622e6e184f3a8ad5b43d0e5fa8c4e407123c88a59a6d55

libX11_URL := https://xorg.freedesktop.org/releases/individual/lib/libX11-1.8.12.tar.xz
libX11_SHA := fa026f9bb0124f4d6c808f9aef4057aad65e7b35d8ff43951cef0abe06bb9a9a

libXrender_URL := https://xorg.freedesktop.org/releases/individual/lib/libXrender-0.9.12.tar.xz
libXrender_SHA := b832128da48b39c8d608224481743403ad1691bf4e554e4be9c174df171d1b97

libXft_URL := https://xorg.freedesktop.org/releases/individual/lib/libXft-2.3.9.tar.xz
libXft_SHA := 60a25b78945ed6932635b3bb1899a517d31df7456e69867ffba27f89ff3976f5

expat_URL := https://github.com/libexpat/libexpat/releases/download/R_2_7_1/expat-2.7.1.tar.xz
expat_SHA := 354552544b8f99012e5062f7d570ec77f14b412a3ff5c7d8d0dae62c0d217c30

gperf_URL := https://ftpmirror.gnu.org/gperf/gperf-3.3.tar.gz
gperf_SHA := fd87e0aba7e43ae054837afd6cd4db03a3f2693deb3619085e6ed9d8d9604ad8

fontconfig_URL := https://gitlab.freedesktop.org/api/v4/projects/890/packages/generic/fontconfig/2.17.1/fontconfig-2.17.1.tar.xz
fontconfig_SHA := 9f5cae93f4fffc1fbc05ae99cdfc708cd60dfd6612ffc0512827025c026fa541

zlib_URL := https://github.com/madler/zlib/releases/download/v1.3.1/zlib-1.3.1.tar.xz
zlib_SHA := 38ef96b8dfe510d42707d9c781877914792541133e1870841463bfa73f883e32

apk_URL := https://gitlab.alpinelinux.org/alpine/apk-tools/-/archive/v3.0.15/apk-tools-v3.0.15.tar.gz
apk_SHA := 98dc1c6b1dc502e720e8e083e55ec12729e72e218873f0fb1c586b94e6170fa5

mbedtls_URL := https://github.com/Mbed-TLS/mbedtls/releases/download/mbedtls-3.6.5/mbedtls-3.6.5.tar.bz2
mbedtls_SHA := 4a11f1777bb95bf4ad96721cac945a26e04bf19f57d905f241fe77ebeddf46d8

busybox_URL := https://busybox.net/downloads/busybox-1.37.0.tar.bz2
busybox_SHA := 3311dff32e746499f4df0d5df04d7eb396382d7e108bb9250e7b519b837043a4

make_URL := https://ftp.gnu.org/gnu/make/make-4.4.1.tar.gz
make_SHA := dd16fb1d67bfab79a72f5e8390735c49e3e8e70b4945a15ab1f81ddb78658fb3

bzip2_URL := https://sourceware.org/pub/bzip2/bzip2-1.0.8.tar.gz
bzip2_SHA := ab5a03176ee106d3f0fa90e381da478ddae405918153cca248e682cd0c4a2269

xz_URL := https://github.com/tukaani-project/xz/releases/download/v5.8.2/xz-5.8.2.tar.xz
xz_SHA := 890966ec3f5d5cc151077879e157c0593500a522f413ac50ba26d22a9a145214

zstd_URL := https://github.com/facebook/zstd/releases/download/v1.5.7/zstd-1.5.7.tar.gz
zstd_SHA := eb33e51f49a15e023950cd7825ca74a4a2b43db8354825ac24fc1b7ee09e6fa3

monocypher_URL := https://monocypher.org/download/monocypher-4.0.2.tar.gz
monocypher_SHA := 38d07179738c0c90677dba3ceb7a7b8496bcfea758ba1a53e803fed30ae0879c

sqlite_URL := https://sqlite.org/2026/sqlite-autoconf-3550000.tar.gz
sqlite_SHA := 1d9c4569215c99f8e8e1c4a8aa405a89105de45bb1ce010a6bfba9dfa74049e8

linenoise_URL := https://github.com/antirez/linenoise/archive/refs/tags/2.0.tar.gz
linenoise_SHA := 97ad7d4041e11d7fa395819fd773c1892dea89e5292342378a8345692ce89c29

mesa_URL := https://archive.mesa3d.org/mesa-26.1.6.tar.xz
mesa_SHA := 5296b88a0f1e012e2cb9ada150a2bbadf728ca81e5a4fb2ab43c83a4d2158606

rust_VERSION := 1.98.1

rustc_VERSION := 1.96.1
rustc_URL := https://static.rust-lang.org/dist/rustc-$(rustc_VERSION)-src.tar.xz
rustc_SHA := 77a6ff3003a4ad0cb00697b043c879e3e1a15d945b1a1f63818903bfc3fa8b98

git_URL := https://www.kernel.org/pub/software/scm/git/git-2.54.1.tar.xz
git_SHA := ca988eb9af7d8770339df7cdc38106fec8244664ff886840767cb9be3ef0e16c

curl_URL := https://curl.se/download/curl-8.24.0.tar.xz
curl_SHA := fc2186817a3966cc99567da5d7284bcd5ed0538d654a634f666ebeeeebe4b174

pcre2_URL := https://github.com/PCRE2Project/pcre2/releases/download/pcre2-10.50/pcre2-10.50.tar.bz2
pcre2_SHA := 7fab184d17d8f24f52deb4eb3782af7484541913cbc75295c5d292b1cf9e1a1d

nil_URL := https://github.com/oxalica/nil/archive/refs/tags/2025-06-13.tar.gz
nil_SHA := 8c4123717827d6e386925a40bacfeb9ee9bc619c6a09edf92c20582ad2d09663

nix-ide_URL := https://open-vsx.org/api/jnoortheen/nix-ide/0.5.13/file/jnoortheen.nix-ide-0.5.13.vsix
nix-ide_SHA := e49a78b25c0815499bbac4d994ec3cb435cb1339e45574bb6f3671991a22b58d

ruby_URL := https://cache.ruby-lang.org/pub/ruby/3.4/ruby-3.4.13.tar.xz
ruby_SHA := 6474dff9c02ea685fc44877a4807a27366bf109b176dad182108bb8c96d09589
yaml_URL := https://pyyaml.org/download/libyaml/yaml-0.2.5.tar.gz
yaml_SHA := c642ae9b75fee120b2d96c712538bd2cf283228d2337df2cf2988e3c02678ef4
yaml_DEFINES := $(addprefix -DYAML_VERSION_,MAJOR=0 MINOR=2 PATCH=5 STRING='"0.2.5"')
php_URL := https://www.php.net/distributions/php-8.5.13.tar.xz
php_SHA := 607602acaf0c3061818e9916ec44a058e8b3d43959a83862b9cd3ec7bf5b785f
xdebug_URL := https://xdebug.org/files/xdebug-3.5.3.tgz
xdebug_SHA := f073de91bea046106abf4d6071c963ea71e58571df6ce58948ceca89d121cb2d

openssl_URL := https://github.com/openssl/openssl/releases/download/openssl-3.5.10/openssl-3.5.10.tar.gz
openssl_SHA := 809c73022dfbda5dc7c6c6908cb838d59cbbace61c02f4e6b5cbf0b3c456ca03

libxslt_URL := https://download.gnome.org/sources/libxslt/1.1/libxslt-1.1.43.tar.xz
libxslt_SHA := 5a3d6b383ca5afc235b171118e90f5ff6aa27e9fea3303065231a6d403f0183a
libxml2_URL := https://download.gnome.org/sources/libxml2/2.13/libxml2-2.13.9.tar.xz
libxml2_SHA := a2c9ae7b770da34860050c309f903221c67830c86e4a7e760692b803df95143a

oniguruma_URL := https://github.com/kkos/oniguruma/releases/download/v6.9.10/onig-6.9.10.tar.gz
oniguruma_SHA := 2a5cfc5ae259e4e97f86b68dfffc152cdaffe94e2060b770cb827238d769fc05

libsodium_URL := https://github.com/jedisct1/libsodium/releases/download/1.0.22-RELEASE/libsodium-1.0.22.tar.gz
libsodium_SHA := adbdd8f16149e81ac6078a03aca6fc03b592b89ef7b5ed83841c086191be3349

libzip_URL := https://libzip.org/download/libzip-1.11.4.tar.xz
libzip_SHA := 8a247f57d1e3e6f6d11413b12a6f28a9d388de110adc0ec608d893180ed7097b

libpng_URL := https://github.com/pnggroup/libpng/archive/refs/tags/v1.6.59.tar.gz
libpng_SHA := 2540302a1844ad2b2b501977abecfa850f265f97b78f065a712ab4074a89f5b5

gcc_VERSION := 15.2.0
gcc_URL := https://ftp.gnu.org/gnu/gcc/gcc-$(gcc_VERSION)/gcc-$(gcc_VERSION).tar.xz
gcc_SHA := 438fd996826b0c82485a29da03a72d71d6e3541a83ec702df4271f6fe025d24e

binutils_URL := https://ftp.gnu.org/gnu/binutils/binutils-2.45.1.tar.xz
binutils_SHA := 5fe101e6fe9d18fdec95962d81ed670fdee5f37e3f48f0bef87bddf862513aa5

gmp_URL := https://ftp.gnu.org/gnu/gmp/gmp-6.3.0.tar.xz
gmp_SHA := a3c2b80201b89e68616f4ad30bc66aee4927c3ce50e33929ca819d5c43538898

mpfr_URL := https://ftp.gnu.org/gnu/mpfr/mpfr-4.2.2.tar.xz
mpfr_SHA := b67ba0383ef7e8a8563734e2e889ef5ec3c3b898a01d00fa0a6869ad81c6ce01

mpc_URL := https://ftp.gnu.org/gnu/mpc/mpc-1.3.1.tar.gz
mpc_SHA := ab642492f5cf882b74aa0cb730cd410a81edcdbec895183ce930e706c1c759b8

musl_URL := https://musl.libc.org/releases/musl-1.2.6.tar.gz
musl_SHA := d585fd3b613c66151fc3249e8ed44f77020cb5e6c1e635a616d3f9f82460512a

cmake_URL := https://github.com/Kitware/CMake/releases/download/v4.2.3/cmake-4.2.3.tar.gz
cmake_SHA := 7efaccde8c5a6b2968bad6ce0fe60e19b6e10701a12fce948c2bf79bac8a11e9

samurai_URL := https://github.com/michaelforney/samurai/releases/download/1.2/samurai-1.2.tar.gz
samurai_SHA := 3b8cf51548dfc49b7efe035e191ff5e1963ebc4fe8f6064a5eefc5343eaf78a5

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

HOST_PYTHON_PACKAGES := host_numpy pythran beniget gast ply
$(foreach package,cython meson $(HOST_PYTHON_PACKAGES),$(SRC)/$(package)/.fetched): $(SRC)/%/.fetched:
	mkdir -p $(DL) $(@D)
	archive=$(DL)/$(notdir $($*_URL))
	[ -f $$archive ] || curl -fL -o $$archive $($*_URL)
	echo "$($*_SHA)  $$archive" | sha256sum -c
	unzip -qo $$archive -d $(@D)
	for p in $(sort $(wildcard $(CURDIR)/deps/$*/patches/*.patch)); do patch -d $(@D) -p1 < $$p; done
	touch $@

UNKERNEL := $(SRC)/unkernel
WASI_CC := $(SRC)/wasi-sdk/bin/clang
SJLJ := -mllvm -wasm-enable-sjlj -mllvm -wasm-use-legacy-eh=false
POSIX := $(BUILD)/posix
POSIX_SOURCES := $(wildcard posix/*.c)
POSIX_SOURCES := $(filter-out posix/emscripten.c posix/ocaml-spawn.c,$(POSIX_SOURCES))
POSIX_WRAPPED := __wasi_fd_read __wasi_fd_write __wasi_poll_oneoff abort accept accept4 access chdir chmod clock_nanosleep dup dup2 dup3 \
  faccessat fchmod fchmodat fcntl fstat fstatat fstatvfs getsockopt inet_ntop inet_pton ioctl isatty lstat nanosleep open openat \
  pipe pipe2 poll raise recv sbrk select send shutdown signal sleep stat statvfs strerror sysconf uname \
  usleep
POSIX_REAL := __wasi_fd_read __wasi_fd_write __wasi_poll_oneoff chdir inet_ntop inet_pton sysconf

UNKERNEL_PACKAGE := $(OUT)/unkernel/package/package.json
unkernel: $(OUT)/unkernel/kwwasi $(OUT)/unkernel/node/wasi.mjs $(UNKERNEL_PACKAGE)

KERNEL := $(BUILD)/kernel
KERNEL_OUT := $(KERNEL)/vendor/build
$(KERNEL)/.linked: $(UNKERNEL)/.fetched
	mkdir -p $(KERNEL)/vendor
	ln -sfn $(KERNEL)/vendor $(UNKERNEL)/vendor
	touch $@

$(KERNEL_OUT)/bundle/unkernel.wasm: $(UNKERNEL)/.fetched $(SRC)/zig/.fetched | $(KERNEL)/.linked
	for step in kernel smp datadisk base; do ZIG=$(SRC)/zig/zig JOBS=$(JOBS) $(NICE) $(UNKERNEL)/kernel/build.sh $$step; done

$(UNKERNEL_PACKAGE): $(KERNEL_OUT)/bundle/unkernel.wasm pnpm-lock.yaml
	published=$(CURDIR)/node_modules/unkernel
	cd $(UNKERNEL)
	pnpm install --frozen-lockfile --ignore-scripts --filter .
	UNKERNEL_GL=$$published/dist UNKERNEL_VK=$$published/dist/kwvk-naga.wasm $(NICE) node_modules/.bin/obuild
	mkdir -p $(@D)
	cp -r dist $(@D)
	cp $$published/package.json $@

UNPACK := $(BUILD)/unpack
SYSROOT := $(SRC)/wasi-sdk/share/wasi-sysroot
UNPACK_CC := $(WASI_CC) --no-default-config --sysroot=$(SYSROOT)
$(OUT)/unpack/unpack.wasm: deps/unpack/unpack.c $(SRC)/xz/.fetched $(SRC)/zstd/.fetched $(SRC)/wasi-sdk/.fetched
	mkdir -p $(@D) $(UNPACK)
	cd $(UNPACK)
	$(SRC)/xz/configure $(XZ_OPTIONS) --disable-encoders CC="$(UNPACK_CC)" CFLAGS=-O2 AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib
	$(NICE) $(MAKE) -j $(JOBS)
	$(UNPACK_CC) -O3 -mexec-model=reactor -I$(SRC)/xz/src/liblzma/api -I$(SRC)/zstd/lib -DZSTD_DISABLE_ASM -Wl,--strip-all,--max-memory=1073741824 \
	  $(CURDIR)/$< $(SRC)/zstd/lib/common/*.c $(SRC)/zstd/lib/decompress/*.c src/liblzma/.libs/liblzma.a -o $@

CODEC_SOURCES := $(addprefix mbedtls/library/,constant_time.c md.c md5.c pkcs5.c platform.c platform_util.c ripemd160.c sha1.c sha256.c sha3.c sha512.c) \
  $(addprefix zlib/,adler32.c crc32.c deflate.c inffast.c inflate.c inftrees.c trees.c zutil.c)
$(OUT)/node/codec.wasm: deps/node/codec.c deps/node/mbedtls-config.h $(SRC)/mbedtls/.fetched $(SRC)/zlib/.fetched $(SRC)/wasi-sdk/.fetched
	mkdir -p $(@D)
	$(UNPACK_CC) -O3 -msimd128 -mexec-model=reactor -DMBEDTLS_CONFIG_FILE='"$(CURDIR)/deps/node/mbedtls-config.h"' -I$(SRC)/mbedtls/include -I$(SRC)/zlib \
	  -Wl,--strip-all,--max-memory=1073741824 $< $(addprefix $(SRC)/,$(CODEC_SOURCES)) -o $@

KEYS_SOURCES := $(patsubst %,mbedtls/library/%.c,aes asn1parse asn1write bignum bignum_core block_cipher chacha20 chachapoly cipher cipher_wrap constant_time des \
  ecdsa ecp ecp_curves gcm md oid platform platform_util poly1305 rsa rsa_alt_helpers sha256) $(addprefix monocypher/src/,monocypher.c optional/monocypher-ed25519.c)
$(OUT)/node/keys.wasm: deps/node/keys.c deps/node/keys-config.h $(SRC)/mbedtls/.fetched $(SRC)/monocypher/.fetched $(SRC)/wasi-sdk/.fetched
	mkdir -p $(@D)
	$(UNPACK_CC) -O3 -mexec-model=reactor -DMBEDTLS_CONFIG_FILE='"$(CURDIR)/deps/node/keys-config.h"' -I$(SRC)/mbedtls/include -I$(SRC)/mbedtls/library \
	  -I$(SRC)/monocypher/src -I$(SRC)/monocypher/src/optional -Wl,--strip-all,--gc-sections,--max-memory=1073741824 $< $(addprefix $(SRC)/,$(KEYS_SOURCES)) -o $@

NODE_SQLITE_OPTIONS := OS_OTHER=1 THREADSAFE=0 TEMP_STORE=3 MAX_MMAP_SIZE=0 DEFAULT_MEMSTATUS=0 DEFAULT_CACHE_SIZE=-16000 OMIT_LOAD_EXTENSION ENABLE_COLUMN_METADATA ENABLE_DBSTAT_VTAB \
  ENABLE_FTS3 ENABLE_FTS3_PARENTHESIS ENABLE_FTS4 ENABLE_FTS5 ENABLE_GEOPOLY ENABLE_MATH_FUNCTIONS ENABLE_PERCENTILE ENABLE_PREUPDATE_HOOK ENABLE_RBU \
  ENABLE_RTREE ENABLE_SESSION ENABLE_STAT4 LIKE_DOESNT_MATCH_BLOBS SOUNDEX
NODE_SQLITE_FUNCTIONS := $(addprefix sqlite3_,open_v2 close close_v2 errcode extended_errcode errmsg errstr extended_result_codes busy_timeout limit exec prepare_v3 step reset finalize \
  clear_bindings sql expanded_sql stmt_readonly stmt_status changes64 total_changes64 last_insert_rowid get_autocommit db_filename db_readonly interrupt \
  serialize deserialize malloc64 free column_count column_type column_double column_int64 column_text column_blob column_bytes column_name column_origin_name \
  column_table_name column_database_name column_decltype bind_parameter_count bind_parameter_name bind_parameter_index bind_null bind_double bind_int64 bind_text bind_blob \
  value_type value_double value_int64 value_text value_blob value_bytes result_null result_double result_int64 result_text result_blob result_error result_error_code \
  aggregate_context backup_init backup_step backup_finish backup_remaining backup_pagecount libversion libversion_number sourceid) \
  $(addprefix sqlite3session_,create attach changeset patchset delete)
$(OUT)/node/sqlite.wasm: deps/node/sqlite.c $(SRC)/sqlite/.fetched $(SRC)/wasi-sdk/.fetched
	mkdir -p $(@D)
	$(UNPACK_CC) -O2 -mexec-model=reactor $(NODE_SQLITE_OPTIONS:%=-DSQLITE_%) -I$(SRC)/sqlite \
	  -Wl,--strip-all,--gc-sections,--max-memory=4294967296 $(NODE_SQLITE_FUNCTIONS:%=-Wl,--export=%) $< $(SRC)/sqlite/sqlite3.c -o $@

$(OUT)/unkernel/kwwasi: $(UNKERNEL)/.fetched $(SRC)/zig/.fetched
	mkdir -p $(@D)
	$(SRC)/zig/zig cc -target aarch64-linux-musl -mcpu=generic -static -O2 -s -o $@ $(UNKERNEL)/guest/src/kwwasi.c

$(OUT)/unkernel/node/wasi.mjs: $(UNKERNEL)/.fetched
	for platform in node web; do
	  node_modules/.bin/esbuild $(UNKERNEL)/js/$$platform/*wasi.ts $(UNKERNEL)/js/$$platform/*wasi-entry.ts \
	    --bundle --format=esm --target=es2024 --external:node:* --out-extension:.js=.mjs --outdir=$(OUT)/unkernel/$$platform
	  sed -i 's/wasi-entry\.ts"/wasi-entry.mjs"/' $(OUT)/unkernel/$$platform/*wasi.mjs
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

$(BUILD)/tests/files-of-threads: tests/files-of-threads.c $(POSIX)/threads/.installed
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
LLVM_NAMES := clang clang++ clang-22 clang++-22 cc c++ lld ld ld.lld ld64.lld lld-link wasm-ld $(foreach name,ar nm objcopy ranlib strip,llvm-$(name) $(name))
LLVM_LEFT_OUT := LLVM_TOOL_DSYMUTIL LLVM_TOOL_LLVM_CGDATA LLVM_TOOL_LLVM_CXXFILT LLVM_TOOL_LLVM_DEBUGINFOD \
  LLVM_TOOL_LLVM_DEBUGINFOD_FIND LLVM_TOOL_LLVM_DWP LLVM_TOOL_LLVM_GSYMUTIL LLVM_TOOL_LLVM_IFS LLVM_TOOL_LLVM_LIBTOOL_DARWIN \
  LLVM_TOOL_LLVM_LIPO LLVM_TOOL_LLVM_ML LLVM_TOOL_LLVM_MT LLVM_TOOL_LLVM_OBJDUMP \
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

comma := ,
rust: $(OUT)/rust/rustc $(OUT)/rust/rust-analyzer $(OUT)/rust/cargo
RUSTC_LIBRARIES := $(BUILD)/clangd/.rustc
$(RUSTC_LIBRARIES): $(OUT)/bin/clangd
	$(NICE) ninja -C $(BUILD)/clangd -j $(JOBS) $(addprefix LLVM,AArch64AsmParser AArch64CodeGen BitWriter Coverage Instrumentation LTO Linker Passes \
	  WebAssemblyAsmParser WebAssemblyCodeGen ipo)
	touch $@

RUSTC_HASH := 31fca3adb283cc9dfd56b49cdee9a96eb9c96ffd
RUSTC_TOOLCHAIN := $(BUILD)/rust/rustup/toolchains/$(rustc_VERSION)-x86_64-unknown-linux-gnu
RUST_LINK_FLAGS := $(addprefix -Clink-arg=,--target=wasm32-wasip1-threads -lwasi-emulated-mman $(SYSROOT)/lib/wasm32-wasip1-threads/eh/libunwind.a \
  -Wl,--import-memory$(comma)--export-memory$(comma)--max-memory=4294967296$(comma)--stack-first$(comma)--strip-all)
RUST_BUILD := --offline --release --target wasm32-wasip1-threads -Zbuild-std=std,panic_unwind -j $(JOBS)
NATIVE_RUST := $(OUT)/rust/rustc $(OUT)/rust/rust-analyzer $(OUT)/rust/cargo
$(NATIVE_RUST): export RUSTUP_HOME := $(BUILD)/rust/rustup
$(NATIVE_RUST): export CARGO_HOME := $(BUILD)/rust/cargo
$(OUT)/rust/rustc: export CARGO_TARGET_DIR := $(BUILD)/rustc
$(NATIVE_RUST): export CARGO_PROFILE_RELEASE_CODEGEN_UNITS := 1
$(NATIVE_RUST): export CARGO_PROFILE_RELEASE_DEBUG := 0
$(NATIVE_RUST): export CARGO_TARGET_WASM32_WASIP1_THREADS_RUSTFLAGS := -Cpanic=unwind -Ctarget-feature=+exception-handling \
  -Cllvm-args=-wasm-use-legacy-eh=false --cap-lints=warn -Zunstable-options -Clink-self-contained=no -Clinker=$(SRC)/wasi-sdk/bin/clang
$(NATIVE_RUST): export RUSTC_BOOTSTRAP := 1
$(NATIVE_RUST): export CFG_RELEASE := $(rustc_VERSION)
$(NATIVE_RUST): export CFG_RELEASE_CHANNEL := stable
$(OUT)/rust/rustc: export CFG_VERSION := $(rustc_VERSION) (31fca3adb 2026-06-26) (Alpine Linux Rust $(rustc_VERSION)-r0)
$(OUT)/rust/rustc: export CFG_VER_DATE := 2026-06-26
$(OUT)/rust/rustc: export CFG_VER_HASH := $(RUSTC_HASH)
$(OUT)/rust/rustc: export CFG_VIRTUAL_RUST_SOURCE_BASE_DIR := /rustc/$(RUSTC_HASH)
$(OUT)/rust/rustc: export CFG_DEFAULT_CODEGEN_BACKEND := llvm
$(OUT)/rust/rustc: export CFG_LIBDIR_RELATIVE := lib
$(OUT)/rust/rustc: export CFG_DISABLE_UNSTABLE_FEATURES := 1
$(NATIVE_RUST): export CFG_COMPILER_HOST_TRIPLE := aarch64-alpine-linux-musl
$(OUT)/rust/rustc: export RUSTC_INSTALL_BINDIR := bin
$(OUT)/rust/rustc: export REAL_LIBRARY_PATH_VAR := LD_LIBRARY_PATH
$(OUT)/rust/rustc: export DOC_RUST_LANG_ORG_CHANNEL := https://doc.rust-lang.org/$(rustc_VERSION)
$(OUT)/rust/rustc: export LLVM_CONFIG := $(CURDIR)/deps/rustc/llvm-config
$(OUT)/rust/rustc: export LLVM_SOURCE := $(SRC)/llvm/llvm
$(OUT)/rust/rustc: export LLVM_BUILD := $(BUILD)/clangd
$(OUT)/rust/rustc: export LLVM_USE_LIBCXX := 1
$(NATIVE_RUST): export CC_wasm32_wasip1_threads := $(SRC)/wasi-sdk/bin/clang
$(OUT)/rust/rustc: export CXX_wasm32_wasip1_threads := $(SRC)/wasi-sdk/bin/clang++
$(NATIVE_RUST): export AR_wasm32_wasip1_threads := $(SRC)/wasi-sdk/bin/llvm-ar
$(OUT)/rust/rustc: export CFLAGS_wasm32_wasip1_threads := --target=wasm32-wasip1-threads
$(OUT)/rust/rustc: export CXXFLAGS_wasm32_wasip1_threads := --target=wasm32-wasip1-threads
$(BUILD)/rust/.installed: $(SRC)/rustc/.fetched
	rustup toolchain install $(rustc_VERSION) --profile minimal --target wasm32-wasip1-threads --no-self-update
	mkdir -p $(RUSTC_TOOLCHAIN)/lib/rustlib/src
	ln -sfn $(SRC)/rustc $(RUSTC_TOOLCHAIN)/lib/rustlib/src/rust
	for crate in $$(sed -nE 's,^\+\+\+ b/(vendor/[^/]*)/.*,\1,p' $(CURDIR)/deps/rustc/patches/*.patch | sort -u); do
	  sed -i 's/"files":{[^}]*}/"files":{}/' $(SRC)/rustc/$$crate/.cargo-checksum.json
	done
	touch $@
$(BUILD)/rust/.installed: export RUSTUP_HOME := $(BUILD)/rust/rustup
$(BUILD)/rust/.installed: export CARGO_HOME := $(BUILD)/rust/cargo

$(BUILD)/rustc/stack.o: deps/linux/stacks.c $(SRC)/wasi-sdk/.fetched
	mkdir -p $(@D)
	$(SRC)/wasi-sdk/bin/clang --target=wasm32-wasip1-threads -pthread -O2 -Wall -c $< -o $@

$(OUT)/rust/rustc: $(BUILD)/rust/.installed $(BUILD)/rustc/stack.o $(RUSTC_LIBRARIES) $(POSIX)/threads/.installed deps/rustc/llvm-config
	mkdir -p $(@D)
	cd $(SRC)/rustc
	touch compiler/rustc/src/main.rs
	$(NICE) cargo +$(rustc_VERSION) rustc -p rustc-main --bin rustc-main --features llvm,max_level_info $(RUST_BUILD:%panic_unwind=%panic_unwind$(comma)test) -- $(RUST_LINK_FLAGS) \
	  $(addprefix -Clink-arg=,$(BUILD)/rustc/stack.o -lc++ -lc++abi -ldl -Wl$(comma)-z$(comma)stack-size=67108864)
	cp $(CARGO_TARGET_DIR)/wasm32-wasip1-threads/release/rustc-main.wasm $@
	$(foreach program,rustdoc clippy-driver cargo-clippy rustfmt cargo-fmt,ln -sfn rustc $(@D)/$(program);)

$(OUT)/rust/rust-analyzer: export CARGO_TARGET_DIR := $(BUILD)/rust-analyzer
$(OUT)/rust/rust-analyzer: $(BUILD)/rust/.installed $(POSIX)/threads/.installed $(wildcard deps/rust-analyzer/home/Cargo.toml deps/rust-analyzer/home/src/*)
	mkdir -p $(@D)
	cd $(SRC)/rustc/src/tools/rust-analyzer
	$(NICE) cargo +$(rustc_VERSION) --config 'patch.crates-io.home.path="$(CURDIR)/deps/rust-analyzer/home"' \
	  rustc -p rust-analyzer --bin rust-analyzer $(RUST_BUILD) -- $(RUST_LINK_FLAGS) -Clink-arg=-Wl,-z,stack-size=8388608
	cp $(CARGO_TARGET_DIR)/wasm32-wasip1-threads/release/rust-analyzer.wasm $@

$(OUT)/guest/proc-macro-host: deps/rustc/proc-macro-host.c $(SRC)/zig/.fetched
	mkdir -p $(@D)
	$(SRC)/zig/zig cc -target aarch64-linux-musl -mcpu=generic -dynamic -O2 -Wall -s -o $@ $<
THREADS_CC := $(WASI_CC) --target=$(THREADS) -pthread

ZIG := $(BUILD)/zig
ZIG_TARGETS := ARM AVR RISCV X86
ZIG_CPU := generic+atomics+bulk_memory+mutable_globals+nontrapping_fptoint+sign_ext+multivalue+reference_types+tail_call
ZIG_RUN := $(NICE) env ZIG_GLOBAL_CACHE_DIR=$(ZIG)/cache ZIG_LOCAL_CACHE_DIR=$(ZIG)/cache $(SRC)/zig/zig
ZIG_BUILD := $(ZIG_RUN) build-obj --zig-lib-dir $(SRC)/zig-compiler/lib -mcpu $(ZIG_CPU) -OReleaseFast -fstrip
NATIVE_ZIG := $(OUT)/zig/zig $(OUT)/zig/zls
zig: $(NATIVE_ZIG)

$(BUILD)/llvm-targets/.built: THREADS_FLAGS := --target=$(THREADS) -pthread
$(BUILD)/llvm-targets/.built: $(TBLGEN)/bin/clang-tblgen $(POSIX)/threads/.installed
	cmake --fresh -G Ninja -S $(SRC)/llvm/llvm -B $(@D) $(LLVM_OPTIONS) $(LLVM_WASI_OPTIONS) \
	  -DLLVM_TARGETS_TO_BUILD="$$(tr ' ' ';' <<< '$(ZIG_TARGETS)')" -DLLVM_ENABLE_THREADS=ON -DCMAKE_OPTIMIZE_DEPENDENCIES=ON
	$(NICE) ninja -C $(@D) -j $(JOBS) $(foreach part,AsmParser CodeGen Desc Info,$(ZIG_TARGETS:%=LLVM%$(part))) LLVMARMUtils LLVMMCDisassembler
	touch $@

$(ZIG)/compiler.o: $(SRC)/zig/.fetched $(SRC)/zig-compiler/.fetched deps/zig-compiler/options.zig
	mkdir -p $(@D)
	$(ZIG_BUILD) -target wasm32-linux-none -fno-compiler-rt -femit-bin=$@ --dep aro --dep build_options \
	  -Mroot=$(SRC)/zig-compiler/src/main.zig -Maro=$(SRC)/zig-compiler/lib/compiler/aro/aro.zig -Mbuild_options=deps/zig-compiler/options.zig

$(ZIG)/libcompiler_rt.a: $(SRC)/zig/.fetched $(SRC)/zig-compiler/.fetched $(SRC)/wasi-sdk/.fetched
	mkdir -p $(@D)
	$(ZIG_BUILD) -target wasm32-wasi -femit-bin=$(ZIG)/compiler_rt.o $(SRC)/zig-compiler/lib/compiler_rt.zig
	$(SRC)/wasi-sdk/bin/llvm-ar rcs $@ $(ZIG)/compiler_rt.o

$(ZIG)/%.o: deps/zig-compiler/%.c posix/linux.h $(POSIX)/threads/.installed
	mkdir -p $(@D)
	$(THREADS_CC) -O2 -Wall -Wno-unused-function -Iposix -c $< -o $@

$(ZIG)/llvm.o: $(SRC)/zig-compiler/.fetched $(RUSTC_LIBRARIES)
	mkdir -p $(@D)
	$(SRC)/wasi-sdk/bin/clang++ --target=$(THREADS) -pthread -O2 -std=c++17 -fno-exceptions -fno-rtti $(WASI_DEFINES) \
	  -D__STDC_CONSTANT_MACROS -D__STDC_FORMAT_MACROS -D__STDC_LIMIT_MACROS -I$(SRC)/llvm/llvm/include -I$(BUILD)/clangd/include \
	  -c $(SRC)/zig-compiler/src/zig_llvm.cpp -o $@

$(OUT)/zig/zig: $(addprefix $(ZIG)/,compiler.o linux.o targets.o llvm.o libcompiler_rt.a) $(BUILD)/llvm-targets/.built $(RUSTC_LIBRARIES)
	mkdir -p $(@D)
	$(NICE) $(SRC)/wasi-sdk/bin/clang++ --target=$(THREADS) -pthread $(filter %.o %.a,$^) \
	  $(patsubst %,$(BUILD)/llvm-targets/lib/libLLVM%*.a,$(ZIG_TARGETS) MCDisassembler) $(BUILD)/clangd/lib/libLLVM*.a -ldl $(WASI_LINK_FLAGS) \
	  -Wl,--import-memory,--export-memory,-z,stack-size=16777216 -o $@

$(ZIG)/zls.o: $(SRC)/zls/.fetched $(SRC)/zig/.fetched $(SRC)/zig-compiler/.fetched
	mkdir -p $(@D)
	cd $(SRC)/zls
	$(ZIG_RUN) build --zig-lib-dir $(SRC)/zig-compiler/lib -Dtarget=wasm32-linux-none -Dcpu=$(ZIG_CPU) -Doptimize=ReleaseSafe -Dstrip=true -p $(@D)

$(OUT)/zig/zls: $(addprefix $(ZIG)/,zls.o linux.o libcompiler_rt.a)
	mkdir -p $(@D)
	$(THREADS_CC) $^ $(WASI_LINK_FLAGS) -Wl,--import-memory,--export-memory -o $@

PYTHON := $(BUILD)/python
PYTHON_HOST := $(BUILD)/python-host
PYTHON_LIBS := $(BUILD)/python-libs
LINUX_LIBS := $(BUILD)/linux-libs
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
freetype_LIBRARY := libfreetype.a
freetype_SOURCES := src/base/ft{base,init,debug,bbox,bdf,bitmap,cid,fstype,gasp,glyph,gxval,mm,otval,patent,pfr,stroke,synth,type1,winfnt}.c \
  builds/unix/ftsystem.c src/{autofit/autofit,bdf/bdf,cache/ftcache,cff/cff,cid/type1cid,gzip/ftgzip,lzw/ftlzw,pcf/pcf,pfr/pfr,psaux/psaux,pshinter/pshinter}.c \
  src/{psnames/psnames,raster/raster,sdf/sdf,sfnt/sfnt,smooth/smooth,svg/svg,truetype/truetype,type1/type1,type42/type42,winfonts/winfnt}.c
freetype_FLAGS := -DFT2_BUILD_LIBRARY -I$(SRC)/freetype/include -D_WASI_EMULATED_MMAN -DHAVE_UNISTD_H -DHAVE_FCNTL_H $(SJLJ)
webp_LIBRARY := libwebp.a
webp_SOURCES := sharpyuv/*.c src/{dec,demux,dsp,enc,mux,utils}/*.c
webp_FLAGS := -I$(SRC)/webp -I$(SRC)/webp/src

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

$(PYTHON_LIBS)/jpeg.built: $(SRC)/jpeg/.fetched $(POSIX)/threads/.installed
	cmake --fresh -G Ninja -S $(SRC)/jpeg -B $(PYTHON_LIBS)/jpeg -DCMAKE_BUILD_TYPE=Release -DCMAKE_TOOLCHAIN_FILE=$(SRC)/wasi-sdk/share/cmake/wasi-sdk-p1.cmake \
	  -DCMAKE_C_FLAGS="--target=$(THREADS) -pthread" -DENABLE_SHARED=OFF -DWITH_SIMD=OFF -DWITH_TURBOJPEG=OFF -DWITH_TOOLS=OFF -DWITH_TESTS=OFF
	$(NICE) ninja -C $(PYTHON_LIBS)/jpeg -j $(JOBS) jpeg-static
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
PYTHON_RUST_EXTENSIONS := pydantic_core rpds_py jiter
PYTHON_EXTENSIONS := numpy contourpy kiwisolver matplotlib pandas pillow $(PYTHON_RUST_EXTENSIONS)
export WASI_SDK := $(SRC)/wasi-sdk
export PYTHON_BUILD := $(PYTHON)
export PYTHON_SOURCE := $(SRC)/python
export PYTHON_TOOLS := $(SRC)/cython:$(SRC)/pybind11:$(SRC)/cppy
matplotlib_OPTIONS := -Dsystem-freetype=true -Dcpp_args="-Wno-c++11-narrowing -I$(SRC)/freetype/include"
pandas_INCLUDES := -I$(SRC)/numpy/numpy/_core/include -I$(EXTENSIONS)/numpy/numpy/_core -I$(EXTENSIONS)/numpy/numpy/_core/include
pandas_OPTIONS := -Dc_args="$(pandas_INCLUDES)" -Dcpp_args="$(pandas_INCLUDES)" -Dcython_args="-I$(SRC)/numpy"
numpy_MESON := $(SRC)/numpy/vendored-meson/meson/meson.py
numpy_OPTIONS := -Dallow-noblas=true -Dblas=none -Dlapack=none -Ddisable-optimization=true

$(EXTENSIONS)/pandas.built: $(EXTENSIONS)/numpy.built

$(EXTENSIONS)/%.built: $(SRC)/%/.fetched $(foreach source,cython meson pybind11 cppy freetype,$(SRC)/$(source)/.fetched) $(PYTHON)/.configured $(filter-out %.txt,$(wildcard deps/python/extensions/*))
	export PATH=$(CURDIR)/deps/python/extensions:$$PATH:$(SRC)/wasi-sdk/bin
	rm -rf $(EXTENSIONS)/$*
	mkdir -p $(EXTENSIONS)
	PYTHONPATH=$(SRC)/meson python3 $(or $($*_MESON),-m mesonbuild.mesonmain) setup $(EXTENSIONS)/$* $(SRC)/$* \
	  --cross-file $(CURDIR)/deps/python/extensions/cross.ini --buildtype release -Db_lto=false -Dwerror=false $($*_OPTIONS)
	PYTHONPATH=$(SRC)/meson $(NICE) ninja -C $(EXTENSIONS)/$* -j $(JOBS)
	touch $@

SHARED := $(CURDIR)/deps/python/libraries
SHARED_BUILD := $(BUILD)/python-shared
SHARED_TOOLS := $(addprefix deps/python/libraries/,f2py numpy-config pythran shared-cc shared-c++ shared.ini) $(foreach package,$(HOST_PYTHON_PACKAGES) cython meson pybind11,$(SRC)/$(package)/.fetched) $(PYTHON)/.configured
SHARED_PATH = $(SHARED):$(CURDIR)/deps/python/extensions:$$PATH:$(SRC)/wasi-sdk/bin
SHARED_OPTIONS := --cross-file $(CURDIR)/deps/python/extensions/cross.ini --cross-file $(SHARED)/shared.ini --buildtype release -Db_lto=false -Dwerror=false
OPENBLAS := $(BUILD)/openblas
OPENBLAS_MAKE = $(NICE) $(MAKE) -C $(OPENBLAS) -j $(JOBS) CC="$(SHARED)/shared-cc -fvisibility=default" HOSTCC=cc AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib \
  TARGET=WASM128_GENERIC NOFORTRAN=1 C_LAPACK=1 NO_LAPACKE=1 NO_SHARED=1 USE_THREAD=0 USE_LOCKING=1 NUM_THREADS=1 CROSS=1 CROSS_SUFFIX= COMMON_OPT="-O2 -w -DOS_EMBEDDED -include pthread.h"

$(OUT)/lib/libopenblas.so: $(SRC)/openblas/.fetched deps/openblas/normalize.py deps/python/libraries/shared-cc
	mkdir -p $(@D) $(OPENBLAS)
	cp -r $(SRC)/openblas/. $(OPENBLAS)
	python3 deps/openblas/normalize.py $(OPENBLAS)
	$(OPENBLAS_MAKE) libs
	$(OPENBLAS_MAKE) netlib
	$(SHARED)/shared-cc -shared -Wl,--whole-archive $(OPENBLAS)/libopenblas.a -Wl,--no-whole-archive -Wl,-soname,libopenblas.so -o $@

$(SHARED_BUILD)/tools/.built: $(SRC)/numpy/.fetched $(SHARED_TOOLS)
	mkdir -p $(@D)
	cp -rp $(foreach package,$(HOST_PYTHON_PACKAGES),$(SRC)/$(package)/.) $(@D)
	export PATH=$(SHARED_PATH) PYTHONPATH=$(SRC)/meson
	cd $(SHARED_BUILD)
	[ -f numpy/build.ninja ] || python3 $(numpy_MESON) setup numpy $(SRC)/numpy $(SHARED_OPTIONS) $(numpy_OPTIONS)
	$(NICE) ninja -C numpy -j $(JOBS) numpy/_core/libnpymath.a numpy/random/libnpyrandom.a
	cp -p numpy/numpy/_core/libnpymath.a tools/numpy/_core/lib
	cp -p numpy/numpy/random/libnpyrandom.a tools/numpy/random/lib
	cp -p $$(find numpy -name _numpyconfig.h) tools/numpy/_core/include/numpy
	printf 'Name: openblas\nDescription: OpenBLAS\nVersion: 0.3.34\nLibs: $(OUT)/lib/libopenblas.so\nCflags: -I$(OPENBLAS)\n' > tools/openblas.pc
	touch $@

SHARED_PACKAGES := $(foreach package,$(shell cat deps/python/libraries/packages.txt),$(firstword $(subst -, ,$(package))))
SHARED_BUILT := $(SHARED_PACKAGES:%=$(SHARED_BUILD)/%.built)
scipy_SHARED := -D_without-fortran=true

$(filter-out %/scipy.built,$(SHARED_BUILT)): $(SHARED_BUILD)/scipy.built
$(SHARED_BUILT): $(SHARED_BUILD)/%.built: $(SRC)/%/.fetched $(SHARED_BUILD)/tools/.built $(OUT)/lib/libopenblas.so deps/python/libraries/install.py
	export PATH=$(SHARED_PATH) PYTHONPATH=$(SRC)/meson:$(SRC)/cython PYTHON_TOOLS=$(SRC)/cython:$(SRC)/pybind11:$(SHARED_BUILD)/tools$(if $(filter-out scipy,$*),:$(SHARED_BUILD)/scipy) PKG_CONFIG_LIBDIR=$(SHARED_BUILD)/tools
	cd $(SHARED_BUILD)
	[ -f $*/build.ninja ] || python3 -m mesonbuild.mesonmain setup $* $(SRC)/$* $(SHARED_OPTIONS) $($*_SHARED)
	$(NICE) ninja -C $* -j $(JOBS)
	python3 $(SHARED)/install.py $(SHARED_BUILD)/$* $(OUT)/lib $$(grep '^$*-' $(SHARED)/packages.txt)
	touch $@

PYTHON_RUST := $(BUILD)/python-rust
pydantic_core_CRATE := pydantic-core lib_pydantic_core.a _pydantic_core
rpds_py_CRATE := rpds-py librpds.a rpds
jiter_CRATE := jiter-python libjiter_python.a jiter

$(PYTHON_RUST_EXTENSIONS:%=$(EXTENSIONS)/%.built): export RUSTUP_HOME := $(BUILD)/rust/rustup
$(PYTHON_RUST_EXTENSIONS:%=$(EXTENSIONS)/%.built): export CARGO_HOME := $(BUILD)/rust/cargo
$(PYTHON_RUST_EXTENSIONS:%=$(EXTENSIONS)/%.built): export PYO3_CONFIG_FILE := $(CURDIR)/deps/python/extensions/pyo3.txt
$(PYTHON_RUST_EXTENSIONS:%=$(EXTENSIONS)/%.built): export CARGO_PROFILE_RELEASE_LTO := thin
$(PYTHON_RUST_EXTENSIONS:%=$(EXTENSIONS)/%.built): $(EXTENSIONS)/%.built: $(SRC)/%/.fetched deps/python/extensions/pyo3.txt
	mkdir -p $(EXTENSIONS)/$*
	rustup toolchain install $(rust_VERSION) --profile minimal --target wasm32-wasip1-threads --no-self-update
	cd $(SRC)/$*
	$(NICE) cargo +$(rust_VERSION) rustc -p $(word 1,$($*_CRATE)) --lib --release --locked -j $(JOBS) \
	  --crate-type staticlib --target wasm32-wasip1-threads --target-dir $(PYTHON_RUST)
	cp $(PYTHON_RUST)/wasm32-wasip1-threads/release/$(word 2,$($*_CRATE)) $(EXTENSIONS)/$*/$(word 3,$($*_CRATE)).native.so
	touch $@

PILLOW := $(EXTENSIONS)/pillow
PILLOW_CC = $(CURDIR)/deps/python/extensions/cc -O2 -w -DPILLOW_VERSION='"12.2.0"' -DHAVE_LIBZ -DHAVE_LIBJPEG \
  $(addprefix -I$(SRC)/,zlib freetype/include webp/src jpeg/src pillow/src/libImaging) -I$(PYTHON_LIBS)/jpeg
PILLOW_IMAGING = $(filter-out %/Jpeg2KDecode.c %/Jpeg2KEncode.c %/TiffDecode.c,$(wildcard $(SRC)/pillow/src/libImaging/*.c)) \
  $(addprefix $(SRC)/pillow/src/,_imaging.c decode.c encode.c map.c display.c outline.c path.c)

$(PILLOW).built: $(foreach source,pillow zlib freetype webp,$(SRC)/$(source)/.fetched) $(PYTHON_LIBS)/jpeg.built $(PYTHON)/.configured deps/python/extensions/cc
	mkdir -p $(PILLOW)/PIL $(PILLOW)/imaging
	cd $(PILLOW)/imaging
	$(NICE) $(PILLOW_CC) -c $(PILLOW_IMAGING)
	$(SRC)/wasi-sdk/bin/llvm-ar rcs ../PIL/_imaging.native.so *.o
	cd ..
	for name in _imagingft _imagingmath _imagingmorph _imagingtk _webp; do
	  $(PILLOW_CC) -c $(SRC)/pillow/src/$$name.c -o $$name.o
	  $(SRC)/wasi-sdk/bin/llvm-ar rcs PIL/$$name.native.so $$name.o
	done
	$(PILLOW_CC) -c $(SRC)/pillow/src/Tk/tkImaging.c
	$(SRC)/wasi-sdk/bin/llvm-ar rcs PIL/_imagingtk.native.so tkImaging.o
	touch $@

TK := $(BUILD)/tk
TK_ROOT := $(TK)/root
TK_CONFIGURE_OPTIONS := --host=aarch64-alpine-linux-musl --build=x86_64-linux-gnu --prefix=/usr --sysconfdir=/etc --localstatedir=/var \
  --disable-shared --enable-static
TK_FLAGS := -O2 -Wno-implicit-function-declaration -D_WASI_EMULATED_MMAN $(SJLJ)
TK_ENVIRONMENT = PKG_CONFIG_PATH= PKG_CONFIG_SYSROOT_DIR=$(TK_ROOT) PKG_CONFIG_LIBDIR=$(TK_ROOT)/usr/lib/pkgconfig:$(TK_ROOT)/usr/share/pkgconfig \
  CC="$(THREADS_CC)" CC_FOR_BUILD=cc AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib NM=$(SRC)/wasi-sdk/bin/llvm-nm \
  CFLAGS="$(TK_FLAGS) $($*_FLAGS)" CPPFLAGS=-I$(TK_ROOT)/usr/include LDFLAGS=-L$(TK_ROOT)/usr/lib PATH="$(TK)/host/bin:$$PATH"
xorgproto_OPTIONS := ac_cv_member_fd_set_fds_bits=yes
libxcb_OPTIONS := --disable-devel-docs --without-doxygen
libX11_FLAGS := -D_POSIX_THREAD_SAFE_FUNCTIONS=200809L -include $(CURDIR)/deps/libX11/wasi.h
libX11_OPTIONS := --disable-specs --without-xmlto --disable-loadable-xcursor --with-keysymdefdir=$(TK_ROOT)/usr/include/X11 xorg_cv_malloc0_returns_null=no
libXrender_OPTIONS := xorg_cv_malloc0_returns_null=no
expat_OPTIONS := --without-docbook --without-examples --without-tests --without-xmlwf
fontconfig_OPTIONS := --disable-docs --disable-nls --disable-cache-build --with-default-fonts=/usr/share/fonts
fontconfig_DIRECTORIES := SUBDIRS="fontconfig fc-case fc-lang src"
TK_LIBRARIES := $(addprefix $(TK_ROOT)/usr/lib/lib,$(addsuffix .a,Xft fontconfig expat Xrender X11 xcb Xau Xdmcp))

$(TK)/libXau.built $(TK)/libXdmcp.built: $(TK)/xorgproto.built
$(TK)/libxcb.built: $(TK)/libXau.built $(TK)/libXdmcp.built $(TK)/xcb-proto.built
$(TK)/libX11.built: $(TK)/libxcb.built $(TK)/xtrans.built deps/libX11/wasi.h
$(TK)/libXrender.built: $(TK)/libX11.built
$(TK)/fontconfig.built: $(TK)/expat.built $(TK)/freetype.built $(TK)/gperf.built
$(TK)/libXft.built: $(TK)/fontconfig.built $(TK)/libXrender.built

$(TK)/%.built: $(SRC)/%/.fetched $(POSIX)/threads/.installed
	mkdir -p $(TK)/$*
	cd $(TK)/$*
	export $(TK_ENVIRONMENT)
	$(SRC)/$*/configure $(TK_CONFIGURE_OPTIONS) $($*_OPTIONS)
	$(NICE) $(MAKE) -j $(JOBS) $($*_DIRECTORIES)
	$(MAKE) install DESTDIR=$(TK_ROOT) $($*_DIRECTORIES)
	find $(TK_ROOT) -name '*.la' -delete
	touch $@

$(TK)/freetype.built: $(PYTHON_LIBS)/freetype.built
	mkdir -p $(TK_ROOT)/usr/lib/pkgconfig
	printf '%s\n' 'Name: freetype2' 'Description: FreeType' 'Version: 26.4.20' > $(TK_ROOT)/usr/lib/pkgconfig/freetype2.pc
	ln -sfn $(SRC)/freetype/include/{ft2build.h,freetype} $(TK_ROOT)/usr/include/
	touch $@

$(TK)/gperf.built: $(SRC)/gperf/.fetched
	mkdir -p $(TK)/gperf
	cd $(TK)/gperf
	$(SRC)/gperf/configure --prefix=$(TK)/host
	$(MAKE) install
	touch $@

$(TK)/tcl.built: $(SRC)/tcl/.fetched $(POSIX)/threads/.installed deps/tcl/wasi.h
	mkdir -p $(TK)/tcl
	cd $(TK)/tcl
	export $(TK_ENVIRONMENT)
	$(SRC)/tcl/unix/configure $(TK_CONFIGURE_OPTIONS) --prefix=/opt/wasm --disable-load --enable-threads tcl_cv_strtod_buggy=ok tcl_cv_strstr_unbroken=ok tcl_cv_strtoul_unbroken=ok
	$(NICE) $(MAKE) -j $(JOBS) CC="$(THREADS_CC) -include $(CURDIR)/deps/tcl/wasi.h" libtcl8.6.a
	$(MAKE) install-libraries install-msgs INSTALL_ROOT=$(TK)/library
	touch $@

$(TK)/tk.built: $(SRC)/tk/.fetched $(TK)/tcl.built $(TK)/libXft.built
	mkdir -p $(TK)/tk
	cd $(TK)/tk
	export $(TK_ENVIRONMENT)
	$(SRC)/tk/unix/configure $(TK_CONFIGURE_OPTIONS) --prefix=/opt/wasm --with-tcl=$(TK)/tcl --enable-threads --enable-xft --disable-xss \
	  --x-includes=$(TK_ROOT)/usr/include --x-libraries=$(TK_ROOT)/usr/lib ac_cv_lib_Xft_XftFontOpen=yes
	$(NICE) $(MAKE) -j $(JOBS) libtk8.6.a
	$(MAKE) install-libraries INSTALL_ROOT=$(TK)/library
	touch $@

TKINTER := $(SRC)/python/Modules/_tkinter.c $(SRC)/python/Modules/tkappinit.c
$(TK)/_tkinter.built: $(TK)/tk.built $(PYTHON)/.configured
	cd $(TK)
	for source in $(TKINTER); do
	  $(THREADS_CC) $(TK_FLAGS) -DWITH_APPINIT=1 -DPy_BUILD_CORE -I$(TK_ROOT)/usr/include $(foreach source,tcl tk,-I$(SRC)/$(source)/generic -I$(SRC)/$(source)/unix) \
	    -I$(SRC)/python/Include -I$(SRC)/python/Include/internal -I$(PYTHON) -c $$source
	done
	touch $@

CTYPES := $(addprefix $(SRC)/python/Modules/_ctypes/,_ctypes.c callbacks.c callproc.c cfield.c stgdict.c)

$(PYTHON)/_ctypes.built: $(PYTHON)/.configured $(addprefix deps/,linux/include/ffi.h python/patches/0009-calls-that-webassembly-lacks.patch)
	mkdir -p $(PYTHON)/ctypes
	cd $(PYTHON)/ctypes
	$(THREADS_CC) -O2 -w -fno-strict-overflow -DPy_BUILD_CORE_MODULE -DHAVE_DLFCN_H -DHAVE_FFI_PREP_CLOSURE_LOC=1 -DHAVE_FFI_CLOSURE_ALLOC=1 -DHAVE_FFI_PREP_CIF_VAR=1 \
	  -I$(CURDIR)/deps/linux/include -I$(SRC)/python/Include -I$(SRC)/python/Include/internal -I$(PYTHON) -c $(CTYPES)
	touch $@

$(OUT)/guest/fc-cache: $(TK)/fontconfig.built
	mkdir -p $(@D)
	$(THREADS_CC) $(TK_FLAGS) -DHAVE_CONFIG_H -I$(TK)/fontconfig -I$(SRC)/fontconfig -I$(TK_ROOT)/usr/include $(SRC)/fontconfig/fc-cache/fc-cache.c \
	  $(addprefix $(TK_ROOT)/usr/lib/lib,fontconfig.a expat.a) $(PYTHON_LIBS)/freetype/libfreetype.a $(PYTHON_LIBS)/zlib/libz.a \
	  -lwasi-emulated-mman -lsetjmp -Wl,--import-memory,--export-memory,--max-memory=1073741824,--strip-all -o $@

$(OUT)/lib/tk8.6/tk.tcl: $(TK)/tk.built
	mkdir -p $(OUT)/lib
	cp -r $(TK)/library/opt/wasm/lib/. $(OUT)/lib
	touch $@

SYMBOLS = $(SRC)/wasi-sdk/bin/llvm-nm --defined-only --extern-only --format=just-symbols --quiet

$(LINUX_LIBS)/exports.txt: $(POSIX)/threads/.installed
	mkdir -p $(@D)
	$(SYMBOLS) $(addprefix $(SYSROOT)/lib/$(THREADS)/,libc.a libsetjmp.a eh/libc++.a eh/libc++abi.a eh/libunwind.a) $$($(THREADS_CC) --print-libgcc-file-name) $(POSIX)/threads/libposix.a | \
	  grep -vE '^(|.*:|__wrap_.*|_*main(_.*)?|_start|_initialize)$$' | sort -u | sed 's/.*/--export=&\n--export-if-defined=__wrap_&/' > $@
	printf "%s\n" --export=pthread_atfork $(POSIX_WRAPPED:%=--export-if-defined=__wrap_%) >> $@

PYTHON_EXTENSION_LIBS := freetype jpeg webp
PYTHON_LIBRARY_FUNCTIONS := Tcl_AppendResult Tcl_CreateCommand Tcl_SetVar Tcl_SetVar2 Tk_FindPhoto Tk_PhotoGetImage Tk_PhotoPutBlock XCloseDisplay XOpenDisplay
PYTHON_WRAPPED := _Py_read _Py_write _PyImport_FindSharedFuncptr pthread_create
PYTHON_FROZEN := $(wildcard deps/python/modules/*.py) $(addprefix $(SRC)/numpy/numpy/_core/,_type_aliases.py arrayprint.py) $(addprefix $(SRC)/python/Lib/multiprocessing/,context.py heap.py)

$(OUT)/bin/python3: $(PYTHON)/.configured $(addprefix deps/linux/,dlfcn.c ffi.c libraries.c include/ffi.h include/libraries.h) $(foreach file,modules.c float-status.c calls.c calls.h extensions/modules.txt libraries/packages.txt symbols-on-demand.mjs,deps/python/$(file)) $(LINUX_LIBS)/exports.txt $(wildcard deps/python/modules/*.py) $(PYTHON_EXTENSIONS:%=$(EXTENSIONS)/%.built) $(PYTHON_EXTENSION_LIBS:%=$(PYTHON_LIBS)/%.built) $(TK)/_tkinter.built $(PYTHON)/_ctypes.built $(OUT)/lib/tk8.6/tk.tcl
	mkdir -p $(@D)
	cd $(PYTHON)
	for source in $(abspath $(PYTHON_FROZEN)); do
	  name=$$(basename $$source .py)
	  $(PYTHON_HOST)/python $(SRC)/python/Programs/_freeze_module.py $$name $$source module_$${name#_}.h
	done
	archives=()
	while read -r package module; do
	  echo "EXTENSION(\"$$package\", \"$$module\", $${module##*/})"
	  archives+=($$(find $(EXTENSIONS)/$${package%-*} -name "$${module##*/}.*.so"))
	done < $(CURDIR)/deps/python/extensions/modules.txt > extensions.h
	sed 's/.*/PACKAGE("&")/' $(SHARED)/packages.txt > packages.h
	for source in $(CURDIR)/deps/{python/{modules,float-status,calls},linux/{dlfcn,ffi,libraries}}.c; do
	  $(THREADS_CC) -O2 -I. -I$(SRC)/python/Include -I$(CURDIR)/deps/linux/include -c $$source
	done
	$(NICE) $(MAKE) -j $(JOBS) libpython3.14.a
	$(SYMBOLS) libpython3.14.a | grep -E '^_?Py' | sort -u | sed 's/^/--export-if-defined=/' > exports.txt
	printf "%s\n" $(PYTHON_LIBRARY_FUNCTIONS:%=--export=%) >> exports.txt
	cat $(LINUX_LIBS)/exports.txt >> exports.txt
	$(NICE) $(MAKE) -j $(JOBS) LINKFORSHARED="modules.o float-status.o calls.o dlfcn.o ffi.o libraries.o -Wl,@$(PYTHON)/exports.txt -Wl,--export-table,--growable-table,--initial-memory=16777216,--export=malloc,--export=__stack_pointer $${archives[*]} $(foreach lib,$(PYTHON_EXTENSION_LIBS),$(PYTHON_LIBS)/$(lib)/lib$(lib).a) $(patsubst %.c,$(TK)/%.o,$(notdir $(TKINTER))) $(patsubst %.c,ctypes/%.o,$(notdir $(CTYPES))) $(TK)/tk/libtk8.6.a $(TK)/tcl/libtcl8.6.a $(TK_LIBRARIES) \
	  -lwasi-emulated-mman -fwasm-exceptions -lsetjmp -lc++ -lc++abi -lunwind -lc-printscan-long-double -Wl,-z,muldefs $(PYTHON_WRAPPED:%=-Wl,--wrap=%)" \
	  -W $(SRC)/python/Programs/python.c python
	$(SRC)/wasi-sdk/bin/llvm-strip python -o python.stripped
	node $(CURDIR)/deps/python/symbols-on-demand.mjs python.stripped $@ _start wasi_thread_start malloc
	for name in python python3.14; do ln -sf python3 $(OUT)/bin/$$name; done

MATPLOTLIB_FONTS := $(OUT)/guest/fontlist-v390.json

$(OUT)/guest/python-packages: deps/python/extensions/modules.txt deps/python/extensions/preferred.txt deps/python/libraries/packages.txt
	mkdir -p $(@D)
	{ cut -d' ' -f1 $<; cat deps/python/extensions/preferred.txt deps/python/libraries/packages.txt; } | tr _ - | sort -u > $@

SDK_LIBRARIES := lib/wasm32-wasip1-threads
SDK_LIBRARY_NAMES := program posix setjmp $(addprefix wasi-emulated-,getpid mman process-clocks signal) c-printscan-long-double c dl clang_rt.builtins c++ c++abi unwind

$(OUT)/sdk/.built: $(wildcard guest/sdk/* guest/sdk/include/*) $(wildcard posix/include/*.h posix/include/sys/*.h) $(POSIX)/threads/.installed $(PYTHON)/.configured $(SHARED_BUILD)/tools/.built $(OUT)/guest/python-packages
	mkdir -p $(@D)/{bin,include,$(SDK_LIBRARIES),numpy,posix,program,python}
	cp $(filter-out %.c %.cpp %/include,$(wildcard guest/sdk/*)) $(@D)/bin
	ln -sf wasm-cc $(@D)/bin/wasm-c++
	ln -sf ../../bin/llvm $(@D)/bin/wasm-ld
	cp -r $(SYSROOT)/include/. $(@D)/include
	cp -r posix/include/. $(@D)/posix
	cp -r $(SRC)/python/Include/. $(PYTHON)/pyconfig.h $(@D)/python
	cp -r $(SHARED_BUILD)/tools/numpy/_core/include/. $(@D)/numpy
	cp $(OUT)/guest/python-packages $(@D)
	$(THREADS_CC) -fPIC -O2 -fwasm-exceptions -fvisibility=hidden -c guest/sdk/exceptions.c -o $(@D)/exceptions.o
	cp -r guest/sdk/include/. $(@D)/program
	for name in main.c files.c personality.c uncaught.cpp; do $(THREADS_CC) -O2 -Wall -fwasm-exceptions $(SJLJ) -isystem guest/sdk/include -c guest/sdk/$$name -o $(@D)/lib/$$name.o; done
	$(SRC)/wasi-sdk/bin/llvm-ar rcs $(@D)/$(SDK_LIBRARIES)/libprogram.a $(@D)/lib/*.o
	rm $(@D)/lib/*.o
	for name in $(SDK_LIBRARY_NAMES); do
	  for directory in $(SYSROOT)/$(SDK_LIBRARIES){,/eh} $(POSIX)/threads $(SRC)/wasi-sdk/lib/clang/*/lib/wasm32-unknown-wasip1-threads; do
	    [ ! -e $$directory/lib$$name.a ] || $(SRC)/wasi-sdk/bin/llvm-strip --strip-debug $$directory/lib$$name.a -o $(@D)/$(SDK_LIBRARIES)/lib$$name.a
	  done
	done
	cp $(SYSROOT)/$(SDK_LIBRARIES)/crt1*.o $(@D)/$(SDK_LIBRARIES)
	printf '%s\n' $(POSIX_WRAPPED:%=-Wl,--wrap=%) $(POSIX_REAL:%=-Wl,--undefined=%) $(filter-out -lc++%,$(SDK_LIBRARY_NAMES:%=-l%)) \
	  -Wl,--import-memory,--export-memory,--max-memory=4294967296,--stack-first -Wl,-z,stack-size=8388608 > $(@D)/lib/program
	touch $@

LINUX_INCLUDES := -isystem $(CURDIR)/deps/linux/include -isystem $(CURDIR)/guest/sdk/include
LINUX_FLAGS = -O2 -D_WASI_EMULATED_MMAN $(LINUX_INCLUDES) $(SJLJ) -ffile-prefix-map=$(SRC)/=
LINUX_TOOLS = CC="$(THREADS_CC)" AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib
LINUX_HOST := --host=aarch64-alpine-linux-musl --build=x86_64-linux-gnu
LINUX_LINK_FLAGS := -Wl,--import-memory,--export-memory,--max-memory=4294967296,--strip-all,--stack-first,-z,stack-size=8388608

$(LINUX_LIBS)/liblinux.a: $(wildcard deps/linux/*.c deps/linux/include/* deps/linux/include/net/*) guest/sdk/files.c $(POSIX)/threads/.installed
	mkdir -p $(LINUX_LIBS)/{linux,include}
	for source in deps/linux/{dlfcn,ffi,interfaces,libraries,linux,stacks,ucontext}.c guest/sdk/files.c; do
	  $(THREADS_CC) $(LINUX_FLAGS) -Wall -Wno-unused-function -c $$source -o $(LINUX_LIBS)/linux/$$(basename $$source .c).o
	done
	$(SRC)/wasi-sdk/bin/llvm-ar rcs $@ $(LINUX_LIBS)/linux/*.o
	for name in dl ffi; do $(SRC)/wasi-sdk/bin/llvm-ar rcs $(LINUX_LIBS)/lib$$name.a; done

define build_openssl
	mkdir -p $(@D)/openssl
	cd $(@D)/openssl
	$(LINUX_TOOLS) $(SRC)/openssl/Configure linux-generic32 --prefix=/usr --openssldir=/etc/ssl threads \
	  $(addprefix no-,asm shared tests apps docs dso engine async secure-memory ui-console afalgeng thread-pool default-thread-pool) $(1)
	$(NICE) $(MAKE) -j $(JOBS) build_libs
	cp libcrypto.a libssl.a $(@D)
endef

$(LINUX_LIBS)/libssl.a: $(SRC)/openssl/.fetched | $(LINUX_LIBS)/liblinux.a
	$(call build_openssl,$(LINUX_FLAGS))
	cp -r $(SRC)/openssl/include/openssl include/openssl $(LINUX_LIBS)/include

$(LINUX_LIBS)/libxml2.a: $(SRC)/libxml2/.fetched | $(LINUX_LIBS)/liblinux.a
	mkdir -p $(LINUX_LIBS)/libxml2
	cd $(LINUX_LIBS)/libxml2
	$(SRC)/libxml2/configure $(LINUX_HOST) --disable-shared $(addprefix --without-,python lzma zlib http ftp threads modules) $(LINUX_TOOLS) CFLAGS="$(LINUX_FLAGS)"
	$(NICE) $(MAKE) -j $(JOBS) libxml2.la
	cp -r $(SRC)/libxml2/include/libxml include/libxml $(LINUX_LIBS)/include
	cp .libs/libxml2.a $@

$(LINUX_LIBS)/libonig.a: $(SRC)/oniguruma/.fetched | $(LINUX_LIBS)/liblinux.a
	mkdir -p $(LINUX_LIBS)/oniguruma
	cd $(LINUX_LIBS)/oniguruma
	$(SRC)/oniguruma/configure $(LINUX_HOST) --disable-shared $(LINUX_TOOLS) CFLAGS="$(LINUX_FLAGS)"
	$(NICE) $(MAKE) -j $(JOBS) -C src
	cp $(SRC)/oniguruma/src/oniguruma.h $(LINUX_LIBS)/include
	cp src/.libs/libonig.a $@

$(LINUX_LIBS)/libsodium.a: $(SRC)/libsodium/.fetched | $(LINUX_LIBS)/liblinux.a
	mkdir -p $(LINUX_LIBS)/libsodium
	cd $(LINUX_LIBS)/libsodium
	$(SRC)/libsodium/configure $(LINUX_HOST) --disable-shared --disable-asm --disable-ssp --disable-pie $(LINUX_TOOLS) CFLAGS="$(LINUX_FLAGS)"
	$(NICE) $(MAKE) -j $(JOBS) -C src
	cp -r $(SRC)/libsodium/src/libsodium/include/* src/libsodium/include/* $(LINUX_LIBS)/include
	cp src/libsodium/.libs/libsodium.a $@

$(LINUX_LIBS)/libpng.a: $(SRC)/libpng/.fetched $(SRC)/zlib/.fetched | $(LINUX_LIBS)/liblinux.a
	cp $(SRC)/libpng/scripts/pnglibconf.h.prebuilt $(LINUX_LIBS)/include/pnglibconf.h
	cp $(SRC)/libpng/png.h $(SRC)/libpng/pngconf.h $(LINUX_LIBS)/include
	$(call archive,$(LINUX_FLAGS) $(addprefix -I,$(LINUX_LIBS)/include $(SRC)/zlib),$(filter-out %/pngtest.c,$(wildcard $(SRC)/libpng/png*.c)))

$(LINUX_LIBS)/libcurl.a: $(SRC)/curl/.fetched $(LINUX_LIBS)/libssl.a $(PYTHON_LIBS)/zlib.built
	mkdir -p $(LINUX_LIBS)/curl
	cd $(LINUX_LIBS)/curl
	PKG_CONFIG=false $(SRC)/curl/configure $(LINUX_HOST) --disable-shared --with-openssl --with-zlib --with-ca-bundle=/etc/ssl/certs/ca-certificates.crt \
	  $(addprefix --without-,libpsl brotli zstd nghttp2 libidn2) $(addprefix --disable-,ldap threaded-resolver ntlm smb docs dependency-tracking) \
	  $(LINUX_TOOLS) CFLAGS="$(LINUX_FLAGS)" CPPFLAGS="$(addprefix -I,$(LINUX_LIBS)/include $(SRC)/zlib)" LIBS="-llinux -lwasi-emulated-mman" \
	  LDFLAGS="$(addprefix -L,$(LINUX_LIBS) $(PYTHON_LIBS)/zlib) -Wl,--import-memory,--export-memory,--max-memory=1073741824"
	sed -i 's/^#define HAVE_ALARM 1/#undef HAVE_ALARM/' lib/curl_config.h
	$(NICE) $(MAKE) -j $(JOBS) -C lib CFLAGS="$(LINUX_FLAGS) -include linux_functions.h"
	cp -r $(SRC)/curl/include/curl $(LINUX_LIBS)/include
	cp lib/.libs/libcurl.a $@

$(LINUX_LIBS)/libzip.a: $(SRC)/libzip/.fetched $(LINUX_LIBS)/libssl.a $(PYTHON_LIBS)/zlib.built $(PYTHON_LIBS)/bzip2.built
	cmake --fresh -G Ninja -S $(SRC)/libzip -B $(LINUX_LIBS)/libzip -DCMAKE_BUILD_TYPE=Release -DCMAKE_TOOLCHAIN_FILE=$(SRC)/wasi-sdk/share/cmake/wasi-sdk-p1.cmake \
	  -DCMAKE_C_FLAGS="--target=$(THREADS) -pthread $(LINUX_FLAGS) -include linux_functions.h" -DBUILD_SHARED_LIBS=OFF \
	  $(patsubst %,-DENABLE_%=OFF,GNUTLS MBEDTLS COMMONCRYPTO WINDOWS_CRYPTO LZMA ZSTD) $(patsubst %,-DBUILD_%=OFF,TOOLS REGRESS EXAMPLES DOC OSSFUZZ) \
	  -DZLIB_INCLUDE_DIR=$(SRC)/zlib -DZLIB_LIBRARY=$(PYTHON_LIBS)/zlib/libz.a -DBZIP2_INCLUDE_DIR=$(SRC)/bzip2 -DBZIP2_LIBRARIES=$(PYTHON_LIBS)/bzip2/libbz2.a \
	  -DOPENSSL_INCLUDE_DIR=$(LINUX_LIBS)/include -DOPENSSL_CRYPTO_LIBRARY=$(LINUX_LIBS)/libcrypto.a -DOPENSSL_SSL_LIBRARY=$(LINUX_LIBS)/libssl.a
	$(NICE) ninja -C $(LINUX_LIBS)/libzip -j $(JOBS)
	cp $(SRC)/libzip/lib/zip.h $(LINUX_LIBS)/libzip/zipconf.h $(LINUX_LIBS)/include
	cp $(LINUX_LIBS)/libzip/lib/libzip.a $@

curl: $(OUT)/bin/curl

$(OUT)/bin/curl: $(LINUX_LIBS)/libcurl.a
	mkdir -p $(@D)
	$(NICE) $(MAKE) -j $(JOBS) -C $(LINUX_LIBS)/curl/src CFLAGS="$(LINUX_FLAGS) -include linux_functions.h -DCURL_STATICLIB" \
	  LDFLAGS="$(addprefix -L,$(LINUX_LIBS) $(PYTHON_LIBS)/zlib) $(LINUX_LINK_FLAGS)"
	cp $(LINUX_LIBS)/curl/src/curl $@

PHP := $(BUILD)/php
php: $(OUT)/php/php85

PHP_BUILT_PYTHON_LIBS := zlib bzip2 sqlite jpeg webp freetype
$(LINUX_LIBS)/bz2/.linked: $(PYTHON_LIBS)/bzip2.built
	mkdir -p $(@D)/{include,lib}
	ln -sf $(SRC)/bzip2/bzlib.h $(@D)/include
	ln -sf $(PYTHON_LIBS)/bzip2/libbz2.a $(@D)/lib
	touch $@

PHP_EXTENSIONS := $(addprefix --with-,libxml zlib openssl curl zip sodium jpeg webp freetype iconv bz2=$(LINUX_LIBS)/bz2 mysqli=mysqlnd pdo-mysql=mysqlnd) \
  $(addprefix --enable-,mbstring bcmath calendar exif ftp gd mysqlnd soap sockets) --without-readline --without-pear
PHP_LIBRARIES = LIBXML_LIBS=-lxml2 OPENSSL_LIBS="-lssl -lcrypto" SQLITE_LIBS=-lsqlite3 ZLIB_LIBS=-lz CURL_LIBS="-lcurl -lssl -lcrypto -lz" ONIG_LIBS=-lonig \
  LIBZIP_LIBS="-lzip -lbz2 -lcrypto -lz" LIBSODIUM_LIBS=-lsodium PNG_LIBS="-lpng -lz" JPEG_LIBS=-ljpeg WEBP_LIBS=-lwebp FREETYPE2_LIBS="-lfreetype -lz"
$(PHP)/.configured: $(SRC)/php/.fetched $(addprefix $(LINUX_LIBS)/,$(addprefix lib,linux.a ssl.a xml2.a onig.a sodium.a png.a curl.a zip.a) bz2/.linked) $(PHP_BUILT_PYTHON_LIBS:%=$(PYTHON_LIBS)/%.built)
	rm -rf $(PHP)
	mkdir -p $(PHP)
	cd $(PHP)
	PKG_CONFIG=false $(PHP_LIBRARIES) $(foreach name,LIBXML OPENSSL SQLITE ZLIB CURL ONIG LIBZIP LIBSODIUM PNG JPEG WEBP FREETYPE2,$(name)_CFLAGS=" ") \
	ac_cv_func_fork=no php_cv_have_stack_limit=yes EXTENSION_DIR=/usr/lib/php85/modules \
	$(SRC)/php/configure $(LINUX_HOST) --prefix=/usr --program-suffix=85 --libdir=/usr/lib/php85 --datadir=/usr/share/php85 --sysconfdir=/etc/php85 --localstatedir=/var --with-layout=GNU \
	  --with-config-file-path=/etc/php85 --with-config-file-scan-dir=/etc/php85/conf.d $(PHP_EXTENSIONS) \
	  $(addprefix --disable-,short-tags cgi phpdbg fiber-asm zend-signals opcache-jit) --without-pcre-jit $(LINUX_TOOLS) CXX="$(SRC)/wasi-sdk/bin/clang++ --target=$(THREADS) -pthread" \
	  CFLAGS="$(LINUX_FLAGS) -DCURL_STATICLIB -DLIBXML_STATIC -DONIG_STATIC -DSODIUM_STATIC -DPHP_CAN_SUPPORT_PROC_OPEN=1 -DPHP_ON_LINUX='\"/usr/bin/php85.emulated\"'" CXXFLAGS="$(LINUX_FLAGS)" \
	  CPPFLAGS="$(addprefix -I,$(LINUX_LIBS)/include $(SRC)/zlib $(SRC)/sqlite $(SRC)/jpeg/src $(PYTHON_LIBS)/jpeg $(SRC)/webp/src $(SRC)/freetype/include)" \
	  LDFLAGS="-L$(LINUX_LIBS) $(PHP_BUILT_PYTHON_LIBS:%=-L$(PYTHON_LIBS)/%) $(LINUX_LINK_FLAGS)" \
	  LIBS="-llinux -lsetjmp -lwasi-emulated-mman"
	sed -i 's/^#define CONFIGURE_COMMAND .*/#define CONFIGURE_COMMAND ""/' main/build-defs.h
	touch $@

XDEBUG_FLAGS = $(LINUX_FLAGS) -fvisibility=hidden -w -include linux_functions.h -include $(PHP)/main/php_config.h \
  $(addprefix -I,$(SRC)/xdebug $(SRC)/xdebug/src $(foreach root,$(PHP) $(SRC)/php,$(root) $(addprefix $(root)/,main Zend TSRM)) $(SRC)/zlib) \
  $(addprefix -DHAVE_,XDEBUG XDEBUG_ZLIB XDEBUG_CLOCK_GETTIME NETINET_IN_H) $(foreach name,zend_extension_entry extension_version_info,-D$(name)=xdebug_$(name))
$(PHP)/libxdebug.a: $(SRC)/xdebug/.fetched $(PHP)/.configured
	$(call archive,$(XDEBUG_FLAGS),$(SRC)/xdebug/xdebug.c $$(find $(SRC)/xdebug/src -name '*.c'))

$(OUT)/php/php85: $(PHP)/.configured $(PHP)/libxdebug.a
	mkdir -p $(@D)
	$(NICE) $(MAKE) -j $(JOBS) -C $(PHP) EXTRA_CFLAGS="-include linux_functions.h" ZEND_EXTRA_LIBS=$(PHP)/libxdebug.a
	cp $(PHP)/sapi/cli/php $@

$(LINUX_LIBS)/libyaml.a: $(SRC)/yaml/.fetched | $(LINUX_LIBS)/liblinux.a
	cp $(SRC)/yaml/include/yaml.h $(LINUX_LIBS)/include
	$(call archive,$(LINUX_FLAGS) -I$(SRC)/yaml/include $(yaml_DEFINES),$(wildcard $(SRC)/yaml/src/*.c))

RUBY := $(BUILD)/ruby
RUBY_CC = $(THREADS_CC) $(filter-out -O2,$(LINUX_FLAGS)) -fno-strict-aliasing
RUBY_LINK_FLAGS = -L. -Wl,--wrap=pthread_create,--undefined=__wrap_pthread_create $(addprefix -L,$(LINUX_LIBS) $(PYTHON_LIBS)/zlib) $(LINUX_LINK_FLAGS:%stack-size=8388608=%stack-size=16777216)
RUBY_LIBRARY_FLAGS = -Wl,@exports.txt,--export-table,--growable-table,--export=malloc,--export=__stack_pointer -fwasm-exceptions -lc++ -lc++abi -lunwind
ruby: $(OUT)/sdk/ruby/extensions/.built

$(OUT)/ruby/ruby: $(SRC)/ruby/.fetched $(addprefix deps/,ruby/spill-pointers.mjs python/symbols-on-demand.mjs) $(addprefix $(LINUX_LIBS)/,exports.txt $(addprefix lib,linux.a ssl.a yaml.a)) $(PYTHON_LIBS)/zlib.built
	rm -rf $(RUBY) $(SRC)/ruby/.bundle
	mkdir -p $(RUBY) $(@D)
	cd $(RUBY)
	rb_cv_binary_elf=yes rb_cv_func_exported='__attribute__((visibility("default")))' rb_cv_stack_grow_dir_aarch64=-1 $(addsuffix =yes,$(addprefix ac_cv_func_fork,_works) ac_cv_func_fork) $(addsuffix =no,$(addprefix ac_cv_func_vfork,_works) ac_cv_func_vfork) \
	  $(SRC)/ruby/configure $(LINUX_HOST) --prefix=/usr --sysconfdir=/etc --with-sitedir=/usr/local/lib/site_ruby --with-coroutine=wasi --with-static-linked-ext \
	  --with-out-ext=win32,win32ole,-test- $(addprefix --disable-,shared rpath install-doc yjit rjit) --without-gmp \
	  CC="$(RUBY_CC)" LD="$(RUBY_CC)" AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib NM=$(SRC)/wasi-sdk/bin/llvm-nm STRIP=true OBJCOPY=: \
	  optflags=-O2 debugflags= warnflags=-w CPPFLAGS="$(addprefix -I,$(LINUX_LIBS)/include $(SRC)/zlib)" LDFLAGS="$(RUBY_LINK_FLAGS)" LIBS="-llinux -lsetjmp -lwasi-emulated-mman"
	flags=(hardenflags= DLDFLAGS= CC="$(RUBY_CC) -include linux_functions.h" LDFLAGS="$(RUBY_LINK_FLAGS)")
	$(NICE) $(MAKE) -j $(JOBS) libruby-static.a "$${flags[@]}" XLDFLAGS=
	$(SYMBOLS) libruby-static.a | grep -E '^(rb|ruby|st|onig|Onig|RUBY)' | sort -u > symbols
	$(SYMBOLS) $(LINUX_LIBS)/liblinux.a | grep -vE '^(|.*:|__wrap_.*)$$' >> symbols
	{ sed 's/^/--export-if-defined=/' symbols; cat $(LINUX_LIBS)/exports.txt; } > exports.txt
	$(NICE) $(MAKE) -j $(JOBS) main "$${flags[@]}" XLDFLAGS="$(RUBY_LIBRARY_FLAGS)"
	node $(CURDIR)/deps/ruby/spill-pointers.mjs ruby ruby.spilled
	node $(CURDIR)/deps/python/symbols-on-demand.mjs ruby.spilled $@ _start wasi_thread_start malloc call_on_this_stack

SDK_LIBS := $(BUILD)/sdk-libs
SDK_LIBS_FLAGS = $(LINUX_FLAGS) -fPIC
SDK_LIBS_CONFIGURE = $(LINUX_HOST) --disable-shared $(LINUX_TOOLS) CFLAGS="$(SDK_LIBS_FLAGS)"

$(SDK_LIBS)/libz.a: $(SRC)/zlib/.fetched | $(LINUX_LIBS)/liblinux.a
	mkdir -p $(@D)
	$(call archive,$(SDK_LIBS_FLAGS) -DHAVE_UNISTD_H,$(wildcard $(SRC)/zlib/*.c))

$(SDK_LIBS)/libsqlite3.a: $(SRC)/sqlite/.fetched | $(LINUX_LIBS)/liblinux.a
	mkdir -p $(@D)
	$(call archive,$(SDK_LIBS_FLAGS) $(SQLITE_OPTIONS:%=-DSQLITE_%),$(SRC)/sqlite/sqlite3.c)

$(SDK_LIBS)/libssl.a: $(SRC)/openssl/.fetched | $(LINUX_LIBS)/liblinux.a
	$(call build_openssl,$(SDK_LIBS_FLAGS))

$(SDK_LIBS)/libyaml.a: $(SRC)/yaml/.fetched | $(LINUX_LIBS)/liblinux.a
	mkdir -p $(@D)
	$(call archive,$(SDK_LIBS_FLAGS) -I$(SRC)/yaml/include $(yaml_DEFINES),$(wildcard $(SRC)/yaml/src/*.c))

$(SDK_LIBS)/libxml2.a: $(SRC)/libxml2/.fetched | $(LINUX_LIBS)/liblinux.a
	mkdir -p $(@D)/libxml2
	cd $(@D)/libxml2
	$(SRC)/libxml2/configure $(SDK_LIBS_CONFIGURE) $(addprefix --without-,python lzma zlib http ftp modules)
	$(NICE) $(MAKE) -j $(JOBS) libxml2.la
	cp .libs/libxml2.a $@

$(SDK_LIBS)/libxslt.a: $(SRC)/libxslt/.fetched $(SDK_LIBS)/libxml2.a
	mkdir -p $(@D)/libxslt
	cd $(@D)/libxslt
	$(SRC)/libxslt/configure $(SDK_LIBS_CONFIGURE) $(addprefix --without-,python crypto plugins) --with-libxml-src=$(@D)/libxml2 CPPFLAGS="$(addprefix -I,$(SRC)/libxml2/include $(@D)/libxml2/include)"
	$(NICE) $(MAKE) -j $(JOBS) -C libxslt libxslt.la
	$(NICE) $(MAKE) -j $(JOBS) -C libexslt libexslt.la
	cp libexslt/.libs/libexslt.a libxslt/.libs/libxslt.a $(@D)

$(OUT)/sdk/ruby/.built: $(OUT)/ruby/ruby $(addprefix deps/ruby/,spill-pointers.mjs frame.c unistd.h) $(wildcard deps/ruby/sdk/*) $(foreach name,z sqlite3 ssl yaml xml2 xslt,$(SDK_LIBS)/lib$(name).a)
	mkdir -p $(@D)/include $(@D)/libraries/include/{libxml,libxslt,libexslt}
	cp $(SRC)/{zlib/{zlib,zconf},sqlite/{sqlite3,sqlite3ext},yaml/include/yaml}.h deps/linux/include/{ffi,ffitarget,ifaddrs}.h deps/ruby/unistd.h $(@D)/libraries/include
	cp -r deps/linux/include/net {$(SRC),$(SDK_LIBS)}/openssl/include/openssl $(@D)/libraries/include
	cp {$(SRC),$(SDK_LIBS)}/libxml2/include/libxml/*.h $(@D)/libraries/include/libxml
	cp $(SRC)/libxslt/libxslt/*.h $(SDK_LIBS)/libxslt/libxslt/xsltconfig.h $(@D)/libraries/include/libxslt
	cp $(SRC)/libxslt/libexslt/*.h $(SDK_LIBS)/libxslt/libexslt/exsltconfig.h $(@D)/libraries/include/libexslt
	for name in z sqlite3 ssl crypto yaml xml2 xslt exslt; do $(SRC)/wasi-sdk/bin/llvm-strip --strip-debug $(SDK_LIBS)/lib$$name.a -o $(@D)/libraries/lib$$name.a; done
	cp $(LINUX_LIBS)/libffi.a $(@D)/libraries
	cp deps/ruby/sdk/* deps/ruby/spill-pointers.mjs $(RUBY)/symbols $(@D)
	cp -r $(SRC)/ruby/include/. $(RUBY)/.ext/include/. $(@D)/include
	$(THREADS_CC) -Os -fPIC -c deps/ruby/frame.c -o $(@D)/frame.o
	touch $@

$(OUT)/sdk/ruby/extensions/.built: vm/ruby-extensions.mjs deps/ruby/extensions.txt | $(OUT)/sdk/ruby/.built $(OUT)/sdk/.built $(OUT)/programs.json $(OUT)/unkernel/node/wasi.mjs $(UNKERNEL_PACKAGE)
	$(NICE) node vm/ruby-extensions.mjs $(OUT) deps/ruby/extensions.txt
	touch $@

APK := $(BUILD)/apk
APK_SOURCES = $(filter-out %/crypto_openssl.c %/io_url_wget.c %/template.c %/apk-static.c,$(wildcard $(SRC)/apk/src/*.c)) \
  $(addprefix $(SRC)/apk/,libfetch/common.c libfetch/fetch.c libfetch/http.c portability/qsort_r.c) $(CURDIR)/deps/apk/linux.c $(CURDIR)/deps/changes/changes.c \
  $(filter-out %/net_sockets.c %/timing.c %/entropy.c %/entropy_poll.c,$(wildcard $(SRC)/mbedtls/library/*.c)) \
  $(wildcard $(addprefix $(SRC)/zlib/,adler32.c compress.c crc32.c deflate.c inf*.c trees.c uncompr.c zutil.c) $(addprefix $(SRC)/zstd/lib/,common/*.c compress/*.c decompress/*.c))
APK_FLAGS = -O2 -std=gnu11 -w -D_GNU_SOURCE -D_WASI_EMULATED_MMAN -include linux_functions.h \
  -DAPK_VERSION=\"3.0.15\" -DAPK_CONFIG_ARCH=\"aarch64\" -DHAVE_ZSTD -DZSTD_DISABLE_ASM -DHAVE_UNISTD_H \
  $(addprefix -DNEED_,GETRANDOM MEMFD_CREATE MKNODAT QSORT_R UNSHARE) -DMBEDTLS_CONFIG_FILE=\"$(CURDIR)/deps/apk/mbedtls.h\" \
  $(addprefix -I,$(APK) deps/apk/include deps/changes posix $(SRC)/mbedtls/include $(addprefix $(SRC)/apk/,portability libfetch src) $(SRC)/zlib $(SRC)/zstd/lib)
APK_WRAPPED := fchownat mkdirat mknodat

apk: $(OUT)/programs/apk

$(APK)/lua: $(SRC)/lua/.fetched
	mkdir -p $(@D)
	$(CC) -O2 -DLUA_USE_POSIX -o $@ $(filter-out %/luac.c,$(wildcard $(SRC)/lua/src/*.c)) -lm

$(APK)/help.h: $(SRC)/apk/.fetched $(APK)/lua
	LUA_PATH="$(SRC)/apk/src/?.lua" $(APK)/lua $(SRC)/apk/src/genhelp.lua $(SRC)/apk/doc/apk*.8.scd > $@

$(OUT)/programs/apk: $(foreach name,apk mbedtls zlib zstd,$(SRC)/$(name)/.fetched) $(APK)/help.h $(POSIX)/.installed $(shell find deps/apk deps/changes -type f)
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

GIT := $(BUILD)/git
GIT_LIBS := $(BUILD)/git-libs
CURL_OPTIONS := --disable-shared --without-ssl --with-zlib --without-brotli --without-zstd --without-nghttp2 --without-libpsl --without-libidn2 \
  $(addprefix --disable-,alt-svc dict docs doh file ftp gopher hsts imap ipfs ldap manual mqtt ntlm pop3 rtsp smb smtp telnet tftp threaded-resolver unix-sockets websockets)
CURL_FLAGS := -D_GNU_SOURCE -D_WASI_EMULATED_MMAN -DHAVE_CONFIG_H -DBUILDING_LIBCURL -DCURL_STATICLIB -DUSE_RUSTLS \
  $(addprefix -I,$(GIT_LIBS)/curl/lib $(SRC)/curl/include $(SRC)/curl/lib $(SRC)/zlib)
CURL_SOURCES = $(filter-out %/vtls/rustls.c,$(wildcard $(SRC)/curl/lib/*.c $(SRC)/curl/lib/*/*.c)) $(CURDIR)/deps/curl/page.c
PCRE2_FLAGS := -DHAVE_CONFIG_H -DPCRE2_CODE_UNIT_WIDTH=8 -DPCRE2_STATIC -DSUPPORT_PCRE2_8 -DSUPPORT_UNICODE $(addprefix -I,$(GIT_LIBS)/pcre2 $(GIT_LIBS)/include $(SRC)/pcre2/src)
PCRE2_SOURCES = $(filter-out $(addprefix %/pcre2,_dftables.c _fuzzsupport.c _jit_test.c demo.c grep.c posix.c posix_test.c test.c),$(wildcard $(SRC)/pcre2/src/*.c)) $(GIT_LIBS)/pcre2/pcre2_chartables.c

define archive
mkdir -p $(basename $@)-objects
objects=()
for source in $(2); do
  object=$(basename $@)-objects/$$(basename $$(dirname $$source))-$$(basename $$source .c).o
  objects+=($$object)
  while (( $$(jobs -rp | wc -l) >= $(JOBS) )); do wait -n; done
  $(NICE) $(THREADS_CC) -O2 $(1) -c $$source -o $$object &
done
wait
$(SRC)/wasi-sdk/bin/llvm-ar rcs $@ $${objects[@]}
endef

git: $(OUT)/bin/git

$(GIT_LIBS)/libcurl.a: $(SRC)/curl/.fetched deps/curl/page.c $(PYTHON_LIBS)/zlib.built
	mkdir -p $(GIT_LIBS)/curl
	cd $(GIT_LIBS)/curl
	$(SRC)/curl/configure $(CURL_OPTIONS) --host=aarch64-linux-musl --disable-dependency-tracking \
	  CC="$(THREADS_CC)" AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib CPPFLAGS=-I$(SRC)/zlib \
	  LDFLAGS="-L$(PYTHON_LIBS)/zlib -Wl,--import-memory,--export-memory,--max-memory=1073741824" LIBS=-lwasi-emulated-mman
	sed -i 's/^#define HAVE_ALARM 1/#undef HAVE_ALARM/' lib/curl_config.h
	$(call archive,$(SJLJ) $(CURL_FLAGS),$(CURL_SOURCES))

$(GIT_LIBS)/libpcre2-8.a: $(SRC)/pcre2/.fetched $(POSIX)/threads/.installed
	mkdir -p $(GIT_LIBS)/{include,pcre2}
	cp $(SRC)/pcre2/src/config.h.generic $(GIT_LIBS)/pcre2/config.h
	cp $(SRC)/pcre2/src/pcre2.h.generic $(GIT_LIBS)/include/pcre2.h
	cp $(SRC)/pcre2/src/pcre2_chartables.c.dist $(GIT_LIBS)/pcre2/pcre2_chartables.c
	$(call archive,$(PCRE2_FLAGS),$(PCRE2_SOURCES))

$(OUT)/bin/git: $(SRC)/git/.fetched $(shell find deps/git -type f) $(GIT_LIBS)/libcurl.a $(GIT_LIBS)/libpcre2-8.a
	mkdir -p $(GIT)
	cp -r $(SRC)/git/. $(GIT)
	cp deps/git/config.mak $(GIT)
	$(THREADS_CC) -O2 $(SJLJ) -Ideps/git/include -c deps/git/wasi.c -o $(GIT_LIBS)/wasi.o
	$(NICE) $(MAKE) -C $(GIT) -j $(JOBS) uname_S=WASI CC="$(THREADS_CC)" AR=$(SRC)/wasi-sdk/bin/llvm-ar \
	  CFLAGS="-O2 -D_WASI_EMULATED_MMAN -DCURL_STATICLIB -DPCRE2_STATIC $(addprefix -I,$(CURDIR)/deps/git/include $(GIT_LIBS)/include $(SRC)/curl/include $(SRC)/zlib)" \
	  LDFLAGS="$(GIT_LIBS)/wasi.o -L$(GIT_LIBS) -L$(PYTHON_LIBS)/zlib -lsetjmp -lwasi-emulated-mman -Wl,--import-memory,--export-memory,--max-memory=4294967296 -Wl,-z,stack-size=1048576,--stack-first,--strip-all" \
	  git git-remote-http
	mkdir -p $(@D)
	cp $(GIT)/git-remote-http $(OUT)/bin/git-remote-https
	cp $(GIT)/git $@

prebuilt = --config 'target.wasm32-wasip1-threads.$(1).rustc-link-search=["$(2)"]' --config 'target.wasm32-wasip1-threads.$(1).rustc-link-lib=["static=$(1)"]' \
  --config 'target.wasm32-wasip1-threads.$(1).include="$(3)"'
$(OUT)/rust/cargo: export CARGO_TARGET_DIR := $(BUILD)/cargo
$(OUT)/rust/cargo: export CFLAGS_wasm32_wasip1_threads := --target=wasm32-wasip1-threads -pthread -DNO_MMAP -Wno-incompatible-pointer-types
$(OUT)/rust/cargo: export CFG_VER_DESCRIPTION := Alpine Linux Rust $(rustc_VERSION)-r0
$(OUT)/rust/cargo: $(BUILD)/rust/.installed $(GIT_LIBS)/libcurl.a $(PYTHON_LIBS)/zlib.built
	mkdir -p $(@D)
	cd $(SRC)/rustc/src/tools/cargo
	$(NICE) cargo +$(rustc_VERSION) $(call prebuilt,curl,$(GIT_LIBS),$(SRC)/curl/include) $(call prebuilt,z,$(PYTHON_LIBS)/zlib,$(SRC)/zlib) \
	  rustc --bin cargo $(RUST_BUILD) -- $(RUST_LINK_FLAGS) -Clink-arg=-Wl,-z,stack-size=8388608
	cp $(CARGO_TARGET_DIR)/wasm32-wasip1-threads/release/cargo.wasm $@

BUSYBOX := $(SRC)/busybox
BUSYBOX_FLAGS = -O2 -fno-strict-aliasing -I$(CURDIR)/deps/busybox/include -I$(CURDIR)/posix -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_PROCESS_CLOCKS -Wno-everything $(SJLJ)
BUSYBOX_LINK = $(WASI_CC) -O2 -Wl,--strip-all,-z,stack-size=1048576,--stack-first,--undefined=__main_argc_argv -o $$@ linux.o $$(core-y) $$(libs-y) \
  -lsetjmp -lwasi-emulated-mman -lwasi-emulated-process-clocks

busybox: $(OUT)/bin/busybox-wasm

$(OUT)/bin/busybox-wasm: $(BUSYBOX)/.fetched $(POSIX)/.installed $(shell find deps/busybox -type f)
	mkdir -p $(@D)
	$(MAKE) -C $(BUSYBOX) allnoconfig
	grep -vwF -e CONFIG_SH_IS_ASH -e "$$(cut -d = -f 1 deps/busybox/config)" $(BUSYBOX)/.config > $(BUSYBOX)/defaults
	cat $(BUSYBOX)/defaults deps/busybox/config > $(BUSYBOX)/.config
	(yes n || true) | head -n 1000 | $(MAKE) -C $(BUSYBOX) oldconfig
	$(WASI_CC) -O2 -Iposix -c deps/busybox/linux.c -o $(BUSYBOX)/linux.o
	$(NICE) $(MAKE) -C $(BUSYBOX) -j $(JOBS) SKIP_STRIP=y HOSTCC=cc CC=$(WASI_CC) LD=$(SRC)/wasi-sdk/bin/wasm-ld \
	  AR=$(SRC)/wasi-sdk/bin/llvm-ar NM=$(SRC)/wasi-sdk/bin/llvm-nm CFLAGS='$(BUSYBOX_FLAGS)' cmd_busybox__='$(BUSYBOX_LINK)' busybox_unstripped
	cp $(BUSYBOX)/busybox_unstripped $@

GNU_MAKE := $(BUILD)/make
GNU_MAKE_FLAGS = $(BUSYBOX_FLAGS) -I$(CURDIR)/deps/make/include
make: $(OUT)/bin/make

$(OUT)/bin/make: $(SRC)/make/.fetched $(POSIX)/.installed $(shell find deps/make -type f) deps/busybox/linux.c
	mkdir -p $(@D) $(GNU_MAKE)
	$(WASI_CC) $(GNU_MAKE_FLAGS) -c deps/busybox/linux.c -o $(GNU_MAKE)/linux.o
	$(WASI_CC) $(GNU_MAKE_FLAGS) -c deps/make/wasi.c -o $(GNU_MAKE)/wasi.o
	cd $(GNU_MAKE)
	$(SRC)/make/configure $(LINUX_HOST) --prefix=/usr --disable-nls --disable-load --without-guile --disable-dependency-tracking ac_cv_func_mkstemp=yes \
	  CC=$(WASI_CC) AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib CFLAGS="$(GNU_MAKE_FLAGS)" \
	  LDFLAGS="-Wl,--strip-all,-z,stack-size=8388608,--stack-first,--undefined=__main_argc_argv" \
	  LIBS="$(GNU_MAKE)/linux.o $(GNU_MAKE)/wasi.o -lwasi-emulated-mman -lwasi-emulated-process-clocks"
	$(NICE) $(MAKE) -j $(JOBS) -C lib
	$(NICE) $(MAKE) -j $(JOBS) make
	cp make $@

GNU := $(BUILD)/gnu
GNU_TARGET := --target=aarch64-alpine-linux-musl
GNU_FLAGS = $(BUSYBOX_FLAGS) -I$(SRC)/zlib -ffile-prefix-map=$(SRC)/=
GNU_CC = CC=$(WASI_CC) CXX=$(SRC)/wasi-sdk/bin/clang++ AR=$(SRC)/wasi-sdk/bin/llvm-ar RANLIB=$(SRC)/wasi-sdk/bin/llvm-ranlib NM=$(SRC)/wasi-sdk/bin/llvm-nm STRIP=true CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++ CFLAGS="$(GNU_FLAGS)" CXXFLAGS="$(GNU_FLAGS)"
GNU_LINK = -Wl,--strip-all,--stack-first,--undefined=__main_argc_argv,--wrap=__main_argc_argv,-z,stack-size=$(1) -L$(GNU)/lib -llinux -lsetjmp -lwasi-emulated-mman -lwasi-emulated-process-clocks
GCC_WITHOUT := -o all-lto-plugin -o all-fixincludes
GCC_PROGRAMS := cc1 cc1plus f951 lto1 collect2 lto-wrapper gfortran cpp gcov
gcc: $(OUT)/gcc/gcc

$(GNU)/tools/bin/aarch64-alpine-linux-musl-ld: $(SRC)/binutils/.fetched
	mkdir -p $(GNU)/cross
	cd $(GNU)/cross
	$(SRC)/binutils/configure $(GNU_TARGET) --prefix=$(GNU)/tools --disable-gdb --disable-gprofng --disable-nls --disable-werror --enable-64-bit-bfd --enable-default-hash-style=gnu
	$(NICE) $(MAKE) -j $(JOBS) MAKEINFO=true
	$(MAKE) MAKEINFO=true install

$(GNU)/lib/libz.a: $(SRC)/zlib/.fetched $(POSIX)/.installed
	mkdir -p $(@D) $(GNU)/zlib
	cd $(GNU)/zlib
	$(WASI_CC) $(GNU_FLAGS) -DHAVE_UNISTD_H -c $(SRC)/zlib/*.c
	$(SRC)/wasi-sdk/bin/llvm-ar rcs $@ *.o

$(GNU)/%.built: $(SRC)/%/.fetched $(POSIX)/.installed
	mkdir -p $(GNU)/$*
	cd $(GNU)/$*
	$(SRC)/$*/configure --host=none-none-none --prefix=$(GNU) --disable-assembly --disable-shared --with-gmp=$(GNU) $(GNU_CC)
	$(NICE) $(MAKE) -j $(JOBS) MAKEINFO=true
	$(MAKE) MAKEINFO=true install
	touch $@

$(GNU)/mpfr.built: $(GNU)/gmp.built
$(GNU)/mpc.built: $(GNU)/mpfr.built

$(GNU)/lib/liblinux.a: deps/gcc/wasi.c deps/busybox/linux.c $(SRC)/gcc/.fetched $(POSIX)/.installed
	mkdir -p $(@D) $(GNU)/linux
	cd $(GNU)/linux
	touch config.h
	$(WASI_CC) $(GNU_FLAGS) -I$(SRC)/gcc/include -c $(CURDIR)/deps/gcc/wasi.c $(CURDIR)/deps/busybox/linux.c
	$(WASI_CC) $(GNU_FLAGS) -I$(SRC)/gcc/include -I. -D_GNU_SOURCE -DBASE_VERSION='"$(gcc_VERSION)"' $(addprefix -DHAVE_,$(addsuffix _H,STDINT STDLIB STRING UNISTD SYS_WAIT SYS_STAT INTTYPES)) \
	  -c $(SRC)/gcc/lto-plugin/lto-plugin.c
	$(SRC)/wasi-sdk/bin/llvm-ar rcs $@ *.o

$(GNU)/binutils/.built: $(SRC)/binutils/.fetched $(GNU)/lib/libz.a $(GNU)/lib/liblinux.a
	mkdir -p $(@D)
	cd $(@D)
	$(SRC)/binutils/configure $(LINUX_HOST) $(GNU_TARGET) $(GNU_CC) LDFLAGS="$(call GNU_LINK,8388608)" --with-sysroot=/ --prefix=/usr --sysconfdir=/etc \
	  $(addprefix --disable-,shared gold gdb gprofng multilib nls werror) $(addprefix --enable-,64-bit-bfd colored-disassembly default-execstack=no default-hash-style=gnu deterministic-archives ld=default new-dtags plugins relro threads) \
	  --without-zstd --with-system-zlib --with-bugurl=https://gitlab.alpinelinux.org/alpine/aports/-/issues
	$(NICE) $(MAKE) -j $(JOBS) MAKEINFO=true all-gas all-ld all-binutils all-gprof
	touch $@

ALPINE_GCC_OPTIONS := --prefix=/usr --mandir=/usr/share/man --infodir=/usr/share/info --build=aarch64-alpine-linux-musl --host=aarch64-alpine-linux-musl --target=aarch64-alpine-linux-musl \
  --enable-checking=release --disable-cet --disable-fixed-point --disable-libstdcxx-pch --disable-multilib --disable-nls --disable-werror --disable-symvers --enable-__cxa_atexit --enable-default-pie --enable-default-ssp \
  --enable-languages=c,c++,d,objc,go,fortran,ada --enable-link-serialization=2 --enable-linker-build-id --with-arch=armv8-a --with-abi=lp64 --disable-libquadmath --disable-libssp --disable-libsanitizer \
  --enable-shared --enable-threads --enable-tls --with-bugurl=https://gitlab.alpinelinux.org/alpine/aports/-/issues --with-system-zlib --with-linker-hash-style=gnu --with-pkgversion='Alpine $(gcc_VERSION)'
$(GNU)/gcc/.configured: export PATH := $(GNU)/tools/bin:$(PATH)
$(GNU)/sysroot/.installed: $(SRC)/musl/.fetched
	$(MAKE) -C $(SRC)/musl ARCH=aarch64 prefix=/usr DESTDIR=$(@D) install-headers
	touch $@

$(GNU)/gcc/.configured: $(SRC)/gcc/.fetched $(GNU)/sysroot/.installed $(GNU)/tools/bin/aarch64-alpine-linux-musl-ld $(GNU)/mpc.built $(GNU)/lib/libz.a $(GNU)/lib/liblinux.a
	mkdir -p $(@D)
	cd $(@D)
	GNATBIND=true GNATMAKE=true GDC=true acx_cv_cc_gcc_supports_ada=yes acx_cv_d_compiler_works=yes \
	$(SRC)/gcc/configure $(filter-out --build=% --host=% --with-pkgversion=% $(gcc_VERSION)',$(ALPINE_GCC_OPTIONS)) $(LINUX_HOST) --with-pkgversion='Alpine $(gcc_VERSION)' $(GNU_CC) LDFLAGS="$(call GNU_LINK,33554432)" \
	  --with-sysroot=/ --with-build-sysroot=$(GNU)/sysroot --with-gmp=$(GNU) --without-isl --disable-bootstrap
	ac_cv_func_popen=no $(NICE) $(MAKE) -j $(JOBS) $(GCC_WITHOUT) configure-gcc MAKEINFO=true TOPLEVEL_CONFIGURE_ARGUMENTS="/home/buildozer/aports/main/gcc/src/gcc-$(gcc_VERSION)/configure $(ALPINE_GCC_OPTIONS)"
	sed -i 's/HAVE_LTO_PLUGIN 0/HAVE_LTO_PLUGIN 2/' gcc/auto-host.h
	mkdir -p fixincludes
	touch fixincludes/full-stamp $@

$(OUT)/gcc/gcc: export PATH := $(GNU)/tools/bin:$(PATH)
$(OUT)/gcc/gcc: $(GNU)/gcc/.configured $(GNU)/binutils/.built
	cd $(GNU)/gcc
	$(NICE) $(MAKE) -j $(JOBS) all-gcc TARGET-gcc="$(GCC_PROGRAMS) xgcc xg++" $(GCC_WITHOUT) MAKEINFO=true
	mkdir -p $(@D)
	cd $(GNU)/binutils
	cp $(addprefix binutils/,addr2line ar objcopy objdump ranlib readelf size strings) gprof/gprof $(@D)
	cp gas/as-new $(@D)/as
	cp ld/ld-new $(@D)/ld
	cp binutils/nm-new $(@D)/nm
	cp binutils/strip-new $(@D)/strip
	cp binutils/cxxfilt $(@D)/c++filt
	ln -sf ld $(@D)/ld.bfd
	cd $(GNU)/gcc/gcc
	cp $(GCC_PROGRAMS) $(@D)
	cp xg++ $(@D)/g++
	ln -sf g++ $(@D)/c++
	cp xgcc $@

cmake: $(OUT)/cmake/cmake $(OUT)/cmake/samu

CMAKE := $(BUILD)/cmake
CMAKE_PROGRAMS := cmake ctest cpack
CMAKE_FLAGS = $(LINUX_FLAGS) --target=$(THREADS) -pthread -isystem $(CURDIR)/deps/cmake/include -include cmake_functions.h
$(OUT)/cmake/cmake: $(SRC)/cmake/.fetched $(wildcard deps/cmake/*.* deps/cmake/include/*) $(LINUX_LIBS)/liblinux.a $(LINUX_LIBS)/libssl.a
	mkdir -p $(@D) $(CMAKE)
	$(WASI_CC) $(CMAKE_FLAGS) -c deps/cmake/mkdtemp.c -o $(CMAKE)/mkdtemp.o
	export CC=$(WASI_CC) CXX=$(SRC)/wasi-sdk/bin/clang++ CFLAGS="$(CMAKE_FLAGS)" CXXFLAGS="$(CMAKE_FLAGS) -fwasm-exceptions"
	export LDFLAGS="-L$(SYSROOT)/lib/$(THREADS)/eh -L$(LINUX_LIBS) -Wl,--import-memory,--export-memory,--max-memory=4294967296,--strip-all,--stack-first,-z,stack-size=8388608"
	export LIBS="$(CMAKE)/mkdtemp.o -llinux -lc-printscan-long-double -lsetjmp -lwasi-emulated-mman"
	cmake --fresh -G Ninja -S $(SRC)/cmake -B $(CMAKE) -DCMAKE_TOOLCHAIN_FILE=$(CURDIR)/deps/cmake/toolchain.cmake -DCMAKE_BUILD_TYPE=Release $(foreach language,C CXX,-DCMAKE_$(language)_FLAGS_RELEASE="-O2 -DNDEBUG") \
	  -DCMAKE_INSTALL_PREFIX=/usr -DCMAKE_DATA_DIR=share/cmake -DCMAKE_DOC_DIR=share/doc/cmake $(patsubst %,-D%=OFF,BUILD_TESTING BUILD_CursesDialog CMAKE_USE_SYSTEM_LIBRARIES) \
	  -DCMAKE_USE_OPENSSL=ON -DOPENSSL_INCLUDE_DIR=$(LINUX_LIBS)/include -DOPENSSL_CRYPTO_LIBRARY=$(LINUX_LIBS)/libcrypto.a -DOPENSSL_SSL_LIBRARY=$(LINUX_LIBS)/libssl.a
	$(NICE) ninja -C $(CMAKE) -j $(JOBS) $(CMAKE_PROGRAMS)
	cp $(CMAKE_PROGRAMS:%=$(CMAKE)/bin/%) $(@D)

$(OUT)/cmake/samu: $(SRC)/samurai/.fetched
	mkdir -p $(@D)
	$(WASI_CC) -O2 -D_WASI_EMULATED_MMAN $(SRC)/samurai/*.c -Wl,--strip-all,--stack-first,-z,stack-size=1048576 -lwasi-emulated-mman -o $@
	ln -sf samu $(@D)/ninja

SHELL_OPTIONS := THREADSAFE=0 DQS=0 OMIT_WAL OMIT_LOAD_EXTENSION MAX_MMAP_SIZE=0 ENABLE_FTS3 ENABLE_FTS3_PARENTHESIS ENABLE_FTS4 ENABLE_FTS5 ENABLE_RTREE ENABLE_GEOPOLY \
  ENABLE_COLUMN_METADATA ENABLE_DBSTAT_VTAB ENABLE_DBPAGE_VTAB ENABLE_STMTVTAB ENABLE_BYTECODE_VTAB ENABLE_EXPLAIN_COMMENTS ENABLE_MATH_FUNCTIONS ENABLE_PERCENTILE \
  ENABLE_PREUPDATE_HOOK ENABLE_SESSION ENABLE_STAT4
SHELL_CC := $(NICE) $(WASI_CC) -O2 -D_WASI_EMULATED_MMAN -DHAVE_LINENOISE=1 $(SHELL_OPTIONS:%=-DSQLITE_%) -I$(SRC)/linenoise

sqlite: $(OUT)/bin/sqlite3

$(OUT)/bin/sqlite3: $(SRC)/sqlite/.fetched $(SRC)/linenoise/.fetched $(POSIX)/.installed deps/sqlite/pipes.c deps/sqlite/shell.h
	mkdir -p $(@D) $(BUILD)/sqlite-shell
	$(SHELL_CC) -I$(SRC)/sqlite -include deps/sqlite/shell.h -c $(SRC)/sqlite/shell.c -o $(BUILD)/sqlite-shell/shell.o
	$(SHELL_CC) -c $(SRC)/sqlite/sqlite3.c -o $(BUILD)/sqlite-shell/sqlite3.o
	$(WASI_CC) -O2 -Wl,--strip-all,-z,stack-size=1048576,--stack-first -o $@ $(BUILD)/sqlite-shell/*.o $(SRC)/linenoise/linenoise.c deps/sqlite/pipes.c -lwasi-emulated-mman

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

$(EROFS_TOOLS)/mkfs.erofs: $(UNKERNEL)/.fetched $(SRC)/zig/.fetched | $(KERNEL)/.linked
	PATH="$(SRC)/zig:$$PATH" $(NICE) $(UNKERNEL)/guest/tools/erofs-utils.sh
	touch $@

GUEST_CC = $(SRC)/zig/zig cc -target aarch64-linux-musl -mcpu=generic -static -O2 -s -Wall -Wextra

$(OUT)/guest/files: guest/files.c $(SRC)/zig/.fetched
	mkdir -p $(@D)
	$(GUEST_CC) -o $@ $<

$(OUT)/guest/java/launcher: guest/java/launcher.c $(SRC)/zig/.fetched
	mkdir -p $(@D)
	$(GUEST_CC) -o $@ $<

$(OUT)/guest/java/version: vm/java-classes.mjs guest/java/Usual.java guest/java/Mistakes.java | vm/vm.mjs $(OUT)/unkernel/kwwasi $(OUT)/unkernel/node/wasi.mjs $(UNKERNEL_PACKAGE)
	mkdir -p $(@D)
	$(NICE) node vm/java-classes.mjs $(OUT) guest/java $(@D)

$(OUT)/guest/wlandr: node_modules/wland/dist/wlandr-linux-arm64.br
	mkdir -p $(@D)
	node -e 'process.stdout.write(zlib.brotliDecompressSync(fs.readFileSync(process.argv[1])))' $< > $@
	chmod 755 $@

$(OUT)/guest/libgallium.so: vm/mesa.mjs $(SRC)/mesa/.fetched | $(OUT)/bin/llvm $(OUT)/unkernel/kwwasi $(OUT)/unkernel/node/wasi.mjs $(UNKERNEL_PACKAGE)
	mkdir -p $(BUILD)/mesa $(@D)
	$(NICE) node vm/mesa.mjs $(OUT) $(SRC)/mesa $(BUILD)/mesa $@

$(BUILD)/nil/bin/nix: vm/nix-answers.mjs | vm/vm.mjs $(OUT)/unkernel/kwwasi $(OUT)/unkernel/node/wasi.mjs $(UNKERNEL_PACKAGE)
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

$(OUT)/programs.json: vm/stubs.mjs vm/stub.mjs $(OUT)/bin/llvm $(OUT)/bin/clangd $(OCAML_TOOLS:%=$(OUT)/bin/%.opt) $(OUT)/bin/ocamllsp $(OUT)/bin/dune $(OUT)/bin/ocamlformat $(OUT)/bin/python3 $(GO_ROOT)/.built $(OUT)/bin/gopls $(OUT)/bin/busybox-wasm $(OUT)/bin/make $(OUT)/bin/git $(OUT)/bin/sqlite3 $(NATIVE_RUST) $(NATIVE_ZIG) $(OUT)/php/php85 $(OUT)/ruby/ruby $(OUT)/bin/curl $(OUT)/gcc/gcc $(OUT)/cmake/cmake $(OUT)/cmake/samu
	$(NICE) node vm/stubs.mjs $(OUT)

$(OUT)/programs/%: guest/programs/%.c $(SRC)/zig/.fetched
	mkdir -p $(@D)
	$(GUEST_CC) -o $@ $<

$(MATPLOTLIB_FONTS): vm/font-list.mjs | vm/vm.mjs $(OUT)/unkernel/node/wasi.mjs $(UNKERNEL_PACKAGE) $(OUT)/bin/python3 $(OUT)/programs.json
	$(NICE) node vm/font-list.mjs $(OUT) $@

$(BUILD)/image.tar: vm/image.mjs $(OUT)/sdk/ruby/.built $(OUT)/sdk/ruby/extensions/.built vm/vm.mjs guest/profile.sh guest/apk guest/patch-pip.sh guest/venv.patch guest/native-programs guest/nix guest/nix.conf $(OUT)/guest/files $(OUT)/guest/wlandr $(OUT)/guest/libgallium.so $(OUT)/guest/nil $(OUT)/guest/fc-cache $(OUT)/guest/proc-macro-host $(OUT)/guest/java/launcher $(OUT)/guest/java/version $(OUT)/unkernel/kwwasi $(OUT)/unkernel/node/wasi.mjs $(GO_ROOT)/.built $(OUT)/bin/gopls $(OUT)/bin/git $(OUT)/guest/python-packages $(MATPLOTLIB_FONTS) $(SHARED_BUILT) $(OUT)/sdk/.built | $(OUT)/programs.json $(UNKERNEL_PACKAGE)
	$(NICE) node vm/image.mjs $(OUT) guest $@

$(OUT)/image.erofs: $(BUILD)/image.tar $(OUT)/programs.json vm/restub.py vm/pack.mjs vm/stub.mjs tests/lsp.mjs web/src/example.js web/src/servers.js $(EROFS_TOOLS)/mkfs.erofs $(UNKERNEL_PACKAGE)
	python3 vm/restub.py $< $(OUT)/stubs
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

$(OUT)/site/index.html: web/index.html web/ports.html web/vite.config.mjs web/files.mjs web/proxied-hosts.json $(shell find web/src -type f) vm/stub.mjs pnpm-lock.yaml $(VSCODE_EXTENSIONS) $(PROGRAMS) $(SRC)/ocaml-platform/.fetched $(SRC)/nix-ide/.fetched $(OUT)/unkernel/node/wasi.mjs $(UNKERNEL_PACKAGE) $(OUT)/unpack/unpack.wasm $(OUT)/node/codec.wasm $(OUT)/node/keys.wasm $(OUT)/node/sqlite.wasm
	$(NICE) $(VITE) build -c web/vite.config.mjs

dev: image $(SRC)/ocaml-platform/.fetched $(SRC)/nix-ide/.fetched $(VSCODE_EXTENSIONS) $(PROGRAMS)
	$(VITE) -c web/vite.config.mjs

preview: image site
	$(VITE) preview -c web/vite.config.mjs

test: all $(addprefix $(BUILD)/tests/,posix posix-threads files-of-threads) $(SRC)/lua/.fetched
	node tests/command-check.mjs
	node tests/inert.mjs
	node tests/persistent-fetch.mjs
	node tests/npm-registry.mjs
	node tests/read-ahead.mjs
	node tests/crypto.mjs $(OUT)
	node tests/sqlite.mjs $(OUT)
	node tests/project-store.mjs $(OUT)
	node tests/run.mjs
	node tests/posix.mjs $(OUT) $(BUILD)/tests
	node tests/apk.mjs $(OUT)
	node tests/project-files.mjs $(OUT) $(BUILD)/tests
	node tests/system-files.mjs $(OUT)
	node tests/busybox.mjs $(OUT)
	node tests/make.mjs $(OUT)
	node tests/gcc.mjs $(OUT)
	node tests/cmake.mjs $(OUT)
	node tests/clang.mjs $(OUT) $(SRC)
	node tests/clangd.mjs $(OUT)
	node tests/build.mjs $(OUT) $(SRC)
	node tests/ocaml.mjs $(OUT)
	node tests/ocamllsp.mjs $(OUT)
	node tests/python.mjs $(OUT)
	node tests/go.mjs $(OUT)
	node tests/git-commands.mjs $(OUT)
	node tests/sqlite-shell.mjs $(OUT)
	node tests/rust.mjs $(OUT)
	node tests/java.mjs $(OUT)
	node tests/zig.mjs $(OUT)
	node tests/php.mjs $(OUT)
	node tests/ruby.mjs $(OUT)
	node tests/gopls.mjs $(OUT)
	OUT=$(OUT) SRC=$(SRC) node tests/ide.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/extensions.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/compilation.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/folder.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/git.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/github.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/node.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/projects.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/space.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/testing.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/testing-go.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/testing-js.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/typescript.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/debug.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/debug-go.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/debug-ruby.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/debug-node.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/languages.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/live.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/loading.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/machine.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/nix.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/notebook.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/offline.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/pages.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/rust-ide.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/java-ide.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/zig-ide.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/fortran-ide.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/php-ide.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/ruby-ide.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/ports.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/run-button.mjs
	OUT=$(OUT) SRC=$(SRC) node tests/frameworks.mjs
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
