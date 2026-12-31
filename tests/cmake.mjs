import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHttpNetwork } from '../web/src/network/backend.js';
import { compareWithEmulated } from './compared.mjs';

const [out, ...wanted] = process.argv.slice(2);

const library = mkdtempSync(join(tmpdir(), 'library-'));
writeFileSync(join(library, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(library C)\nadd_library(library library.c)\n');
writeFileSync(join(library, 'library.c'), 'int library(void) { return 42; }\n');
const LIBRARY = execFileSync('tar', ['cz', '--transform=s:^:library-1.0/:', '-C', library, 'CMakeLists.txt', 'library.c']);
rmSync(library, { recursive: true });

const SOURCES = {
  'app/CMakeLists.txt': `cmake_minimum_required(VERSION 3.20)
project(app VERSION 1.2.3 LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
option(LOUD "Speak louder" OFF)
include(CheckIncludeFile)
include(CheckCXXSourceCompiles)
include(GNUInstallDirs)
check_include_file(sys/epoll.h HAVE_EPOLL)
check_cxx_source_compiles("int main() { return __cpp_concepts > 0 ? 0 : 1; }" HAVE_CONCEPTS)
check_cxx_source_compiles("int main() { return nothing; }" HAVE_NOTHING)
find_package(Threads REQUIRED)
find_package(Python3 COMPONENTS Interpreter)
find_program(SHELL_PATH sh)
configure_file(config.h.in config.h)
execute_process(COMMAND sh -c "echo from a shell; echo oops >&2; exit 3" OUTPUT_VARIABLE said ERROR_VARIABLE complained RESULT_VARIABLE status OUTPUT_STRIP_TRAILING_WHITESPACE)
execute_process(COMMAND echo a b c COMMAND tr " " "\\n" COMMAND sort -r OUTPUT_VARIABLE sorted)
string(REPLACE "\\n" ";" sorted "\${sorted}")
message(STATUS "\${said} \${complained} \${status} \${sorted} \${SHELL_PATH} \${Python3_VERSION}")
file(GLOB sources CONFIGURE_DEPENDS source/*.cc)
file(SHA256 \${CMAKE_SOURCE_DIR}/config.h.in hash)
string(JSON third GET [[{"a": [1, 2, {"b": 3}]}]] a 2 b)
string(REGEX MATCHALL "[0-9]+" numbers "a1b22c333")
math(EXPR sum "(3 + 4) * 0x10" OUTPUT_FORMAT HEXADECIMAL)
message(STATUS "\${LINUX} \${CMAKE_HOST_LINUX} \${CMAKE_HOST_SYSTEM} \${CMAKE_ROOT} \${hash} \${third} \${numbers} \${sum}")
add_custom_command(OUTPUT generated.cc COMMAND \${CMAKE_COMMAND} -DOUT=generated.cc -P \${CMAKE_SOURCE_DIR}/generate.cmake DEPENDS generate.cmake VERBATIM)
add_library(core STATIC \${sources} generated.cc)
add_library(shared SHARED shared.c)
set_target_properties(shared PROPERTIES VERSION 1.2.3 SOVERSION 1)
target_include_directories(core PUBLIC source PRIVATE \${CMAKE_BINARY_DIR})
target_link_libraries(core PUBLIC Threads::Threads)
target_compile_definitions(core PRIVATE $<$<BOOL:\${LOUD}>:LOUD>)
add_executable(app main.cc)
target_link_libraries(app PRIVATE core shared)
target_precompile_headers(core PRIVATE <string>)
add_custom_target(greet COMMAND \${CMAKE_COMMAND} -E echo "Hello from a target")
install(TARGETS app shared)
install(FILES config.h.in DESTINATION \${CMAKE_INSTALL_DATADIR}/app)
enable_testing()
add_test(NAME works COMMAND app)
add_test(NAME fails COMMAND app wrong)
add_test(NAME expected COMMAND app wrong)
add_test(NAME slow COMMAND sleep 5)
set_tests_properties(expected PROPERTIES WILL_FAIL ON)
set_tests_properties(slow PROPERTIES TIMEOUT 1)
set(CPACK_GENERATOR TGZ ZIP TXZ)
set(CPACK_PACKAGE_FILE_NAME app)
include(CPack)
`,
  'app/config.h.in': '#cmakedefine HAVE_EPOLL\n#cmakedefine HAVE_CONCEPTS\n#cmakedefine HAVE_NOTHING\n#define VERSION "@PROJECT_VERSION@"\n',
  'app/generate.cmake': 'file(WRITE ${OUT} "int generated() { return 7; }\\n")\n',
  'app/source/hello.h': '#pragma once\n#include <string>\nstd::string hello(const std::string &name);\n',
  'app/source/hello.cc': '#include "hello.h"\n#include "config.h"\nint generated();\nstd::string hello(const std::string &name) {\n#ifdef LOUD\n  return "HELLO " + name;\n#else\n  return "hello " + name + " " VERSION " " + std::to_string(generated());\n#endif\n}\n',
  'app/shared.c': 'int shared(void) { return 1; }\n',
  'app/main.cc': '#include "hello.h"\n#include <iostream>\nextern "C" int shared(void);\nint main(int argc, char **) {\n  std::cout << hello("you") << shared() << std::endl;\n  return argc - 1;\n}\n',
  'app/CMakePresets.json': JSON.stringify({
    version: 6,
    configurePresets: [{ name: 'loud', generator: 'Ninja', binaryDir: '${sourceDir}/build/${presetName}', cacheVariables: { LOUD: 'ON', CMAKE_BUILD_TYPE: 'Release' } }],
    buildPresets: [{ name: 'loud', configurePreset: 'loud' }],
    testPresets: [{ name: 'loud', configurePreset: 'loud', filter: { include: { name: 'works' } }, output: { verbosity: 'verbose' } }],
  }),
  'fetching/CMakeLists.txt': `cmake_minimum_required(VERSION 3.24)
project(fetching C)
include(FetchContent)
FetchContent_Declare(library URL https://files.example/library.tar.gz URL_HASH SHA256=${createHash('sha256').update(LIBRARY).digest('hex')})
FetchContent_MakeAvailable(library)
add_executable(fetching main.c)
target_link_libraries(fetching library)
foreach(name library.tar.gz nothing)
  file(DOWNLOAD https://files.example/\${name} \${name} STATUS status)
  message(STATUS "\${status}")
endforeach()
`,
  'fetching/main.c': 'int library(void);\nint main(void) { return library() - 42; }\n',
  'bad/syntax/CMakeLists.txt': 'cmake_minimum_required(VERSION 3.20)\nproject(bad NONE)\nmessage("a" b\n',
  'bad/target/CMakeLists.txt': 'cmake_minimum_required(VERSION 3.20)\nproject(bad C)\nadd_executable(bad nothing.c)\ntarget_link_libraries(missing bad)\nnothing()\nfind_package(Nothing REQUIRED)\n',
  'bad/source/CMakeLists.txt': 'cmake_minimum_required(VERSION 3.20)\nproject(bad C)\nadd_executable(bad bad.c)\nadd_executable(good good.c)\n',
  'bad/source/bad.c': 'int main(void) { return nothing; }\n',
  'bad/source/good.c': 'int main(void) { return 0; }\n',
  'host.cmake': 'cmake_host_system_information(RESULT x QUERY OS_NAME OS_RELEASE OS_PLATFORM IS_64BIT NUMBER_OF_LOGICAL_CORES NUMBER_OF_PHYSICAL_CORES TOTAL_PHYSICAL_MEMORY TOTAL_VIRTUAL_MEMORY HOSTNAME FQDN PROCESSOR_NAME DISTRIB_ID)\nmessage("${x} ${LINUX} ${CMAKE_HOST_LINUX} ${UNIX} ${CMAKE_HOST_SYSTEM_NAME}")\n',
  'files/a.txt': 'one\n',
  'files/deep/b.txt': 'two\n',
  'loop/build.ninja': 'rule touch\n  command = touch $out\n  description = TOUCH $out\nrule fail\n  command = echo before; exit 4\nbuild a: touch b\nbuild b: touch\nbuild c: fail\nbuild x: touch y\nbuild y: touch x\ndefault a\n',
};

const CASES = {
  Makefiles: 'cmake -S app -B make && cmake --build make && ./make/app && cat make/config.h make/compile_commands.json',
  'nothing to do': 'cmake --build make | sort; cmake make; touch app/main.cc; cmake --build make -j 3 | sort; cmake --build make --target greet; make -C make help',
  tests: 'ctest --test-dir make; echo $?; ctest --test-dir make -j 4 -E slow --output-on-failure | sed "s:^[0-9]/3 ::" | sort; ctest --test-dir make -N; ctest --test-dir make -R works -V',
  installation: 'cmake --install make --prefix /tmp/work/installed; ./installed/bin/app; DESTDIR=/tmp/work/staged cmake --install make --prefix /usr; readlink installed/lib/*',
  Ninja: 'cmake -G Ninja -DCMAKE_BUILD_TYPE=Debug app -B ninja && ninja -C ninja && ./ninja/app; ninja -C ninja; ninja -C ninja -t clean; ninja -C ninja -j 1 -v; cmake --build ninja --target greet',
  presets: 'cd app; cmake --list-presets; cmake --preset loud && cmake --build --preset loud && ctest --preset loud; cmake --preset nothing',
  packages: 'cd make; cpack; tar tzf app.tar.gz | sort; unzip -l app.zip | awk "{print \\$1, \\$4}"; tar tJf app.tar.xz | sort; cpack -G Nothing; rm -r _CPack_Packages app.tar.gz app.zip app.tar.xz',
  downloads: 'cmake -S fetching -B fetched && cmake --build fetched && ./fetched/fetching; echo $?; ls fetched fetched/_deps',
  mistakes: 'for name in syntax target source; do cmake -S bad/$name -B bad/$name/build; echo $?; done; cmake --build bad/source/build -- -k; echo $?; cmake nowhere; echo $?; cmake --nothing; echo $?; cmake; echo $?',
  'commands of its own': 'cd files; cmake -E tar czf ../files.tgz .; cmake -E tar tzf ../files.tgz; cmake -E copy_directory . ../copied; cmake -E compare_files a.txt deep/b.txt; echo $?; cmake -E env A=1 sh -c "echo \\$A"; cmake -E sha256sum a.txt; cmake -E capabilities | sed "s/[][{},]/&\\n/g" | sort | md5sum; cmake -E time true > /dev/null; cmake -E make_directory x/y; cmake -E rm -rf x; cmake -E create_symlink a.txt link; cmake -E cat link; cmake -E touch new; cmake -E chdir deep pwd; cmake -E nothing 2>&1 | tail -n +3; rm ../files.tgz',
  help: 'cmake --version; ctest --version; cpack --version; ninja --version; cmake --help; cmake --help-command add_library | md5sum; cmake --help-module-list | md5sum; cmake --system-information 2>&1 | grep -c "^CMAKE_"; ctest --help | md5sum; cpack --help | md5sum',
  'what it knows': 'cmake -LAH -N make | md5sum; cmake -P host.cmake; cmake --graphviz=graph.dot make; cmake --trace-expand -N -P app/generate.cmake -DOUT=x; cmake --trace -DOUT=traced -P app/generate.cmake',
  samurai: 'cd loop; ninja; ninja; ninja -n a; ninja c; echo $?; ninja x; echo $?; ninja nothing; echo $?; ninja -t targets all; ninja -t query a; ninja -t compdb; ninja -t graph; ninja -j 0 a; ninja -C nowhere',
};

const TIMES = [
  [/\(\d+\.\d+s\)/g, '(s)'],
  [/ +\d+\.\d+ sec/g, ' sec'],
  [/cmTC_\w{5}/g, 'cmTC'],
  [/TryCompile-\w{6}/g, 'TryCompile'],
  [/^\[[ \d]+%\] /gm, ''],
];

const { backend: net, certificate } = await createHttpNetwork(async ({ url }) => (url.endsWith('/library.tar.gz') ? new Response(LIBRARY) : new Response(null, { status: 404 })));
const failures = await compareWithEmulated({
  out, wanted, net, certificate,
  packages: ['cmake', 'samurai', 'g++'],
  programs: ['cmake', 'ctest', 'cpack', 'samu'].map((name) => `/usr/bin/${name}`),
  sources: SOURCES,
  cases: CASES,
  shell: (command) => `PATH=$PATH:/opt/wasm/bin; ${command}`,
  sameOutput: (output) => TIMES.reduce((text, [time, same]) => text.replace(time, same), output),
  ignored: /\/Makefile2$|\/compiler_depend\.make$|CMakeConfigureLog\.yaml$|\/Testing\/|\.ninja_log$|\.ninja_deps$|-stamp\/|\.log$|\.gch$|CMakeDetermineCompilerABI_\w+\.bin$/,
});
process.exit(failures ? 1 : 0);
