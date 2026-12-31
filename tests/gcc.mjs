import { compareWithEmulated } from './compared.mjs';

const [out, ...wanted] = process.argv.slice(2);

const SOURCES = {
  'a.c': '#include <math.h>\n#include <stdio.h>\n#include <stdlib.h>\nstatic double area(double r) { return M_PI * r * r; }\nint main(int argc, char **argv) {\n  int a[4] = {argc, 2, 3, 4}, sum = 0;\n  for (int i = 0; i < 4; i++) sum += a[i];\n  printf("%d %.3f\\n", sum, area(argc));\n  return 0;\n}\n',
  'b.cc': '#include <algorithm>\n#include <iostream>\n#include <map>\n#include <stdexcept>\n#include <string>\n#include <vector>\ntemplate <class T> T twice(T x) { return x + x; }\nint main() {\n  std::map<std::string, std::vector<int>> m{{"x", {3, 1, 2}}};\n  std::sort(m["x"].begin(), m["x"].end());\n  try { throw std::runtime_error(twice(std::string("oops"))); }\n  catch (const std::exception &e) { std::cout << e.what() << m["x"][0] << std::endl; }\n}\n',
  'library.c': '#include "library.h"\nint answer(void) { return 42; }\n__thread int counter;\n',
  'library.h': 'int answer(void);\n',
  'user.c': '#include "library.h"\n#include <stdio.h>\nint main(void) { return printf("%d\\n", answer()) < 0; }\n',
  'bad.c': '#include <stdio.h>\nint f(int a) { return a }\nint g(void) { char *p = 1; int unused; printf("%s", 3); return undeclared; }\n',
  'bad.cc': '#include <vector>\n#include <string>\nint main() { std::vector<std::string> v; v.push_back(3.5); std::string s = v; return s.nothing(); }\n',
  'openmp.c': '#include <omp.h>\n#include <stdio.h>\nint main(void) {\n  long sum = 0;\n#pragma omp parallel for reduction(+:sum) num_threads(4)\n  for (int i = 0; i < 1000; i++) sum += i;\n  return printf("%ld\\n", sum) < 0;\n}\n',
  'start.s': '.globl _start\n.text\n_start:\n  mov x8, #93\n  mov x0, #7\n  svc #0\n.data\n.quad _start\n',
  'hello.f90': 'program hello\n  implicit none\n  real :: x(3) = [1.0, 2.0, 3.0]\n  print *, "sum", sum(x), dot_product(x, x)\nend program hello\n',
  'unfinished.f90': 'program unfinished\n  if (.true.) then\n    print *, 1\n',
  'module.cc': 'export module greeting;\nexport int answer() { return 42; }\n',
  'import.cc': 'import greeting;\nint main() { return answer() - 42; }\n',
};
const CASES = {
  'a C program': 'gcc a.c && ./a.out',
  'a C++ program': 'g++ b.cc && ./a.out',
  'optimised, with debug information': 'gcc -O2 -g -Wall -Wextra a.c -lm && ./a.out && g++ -O3 -g3 -std=c++23 -o b b.cc && ./b',
  'other output': 'gcc -S a.c; gcc -E a.c | tail -5; gcc -MMD -MP -c library.c user.c; g++ -save-temps -c b.cc; echo "int x;" | gcc -xc - -c -o x.o; gcc -pipe -c a.c -o pipe.o',
  'static and shared libraries': 'gcc -c library.c && ar rcs liblibrary.a library.o && gcc user.c -L. -llibrary -o one && gcc -shared -fPIC -Wl,-soname,libshared.so library.c -o libshared.so && gcc user.c -L. -lshared -Wl,-rpath,. -o two && gcc -static user.c library.c -o three && ./one && ./two && ./three',
  'link time optimisation': 'gcc -O2 -flto -c library.c user.c && gcc -O2 -flto library.o user.o && ./a.out && g++ -O2 -flto=2 -s b.cc -o b && ./b && gcc-ar rcs liblto.a library.o && gcc -O2 -flto user.o -L. -llto -o c && ./c',
  'precompiled headers': 'g++ -x c++-header library.h -o library.h.gch && cp b.cc pch.cc && sed -i "1i #include \\"library.h\\"" pch.cc && g++ -Winvalid-pch -H -c pch.cc 2>&1 | head -3; rm library.h.gch',
  modules: 'g++ -std=c++20 -fmodules -c module.cc && g++ -std=c++20 -fmodules -c import.cc && g++ module.o import.o && ./a.out; echo $?; rm -r gcm.cache',
  coverage: 'gcc --coverage a.c -lm && ./a.out && gcov -t a-a.c | tail -12',
  profiling: 'gcc -pg a.c -o profiled; gcc -fprofile-generate a.c && ./a.out && gcc -fprofile-use a.c -o faster && ./faster; rm *.gcda',
  threads: 'gcc -O2 -fopenmp openmp.c && ./a.out',
  'this processor': 'gcc -march=native -O2 -S a.c; gcc -mcpu=native -### a.c 2>&1 | grep -o "mcpu=[^ ]*" | sort -u',
  'errors in C': 'gcc -Wall bad.c; echo $?; gcc nothing.c; echo $?; gcc a.c -lnothing; echo $?; gcc user.c; echo $?; gcc -fnot-an-option a.c; echo $?; gcc; echo $?',
  'errors in C++': 'g++ bad.cc; echo $?; gcc -fdiagnostics-color=always -Wall bad.c; gcc -fdiagnostics-format=json bad.c',
  'what it says about itself': 'gcc --version; g++ -dumpmachine; gcc -dumpspecs | md5sum; gcc -print-search-dirs; gcc -print-file-name=libstdc++.so; gcc -print-prog-name=cc1; gcc -Q --help=target; gcc --help=warnings | md5sum; ld --version; as --version; ld --verbose | md5sum',
  assembler: 'as start.s -o start.o && ld start.o -o start && ./start; echo $?; ld -r start.o library.o -o both.o; as bad.c; echo $?; ld nothing.o; echo $?; ld -shared start.o -Map=map -o s.so',
  'reading objects': 'g++ -g -c b.cc -o r.o; nm -C r.o | tail -5; objdump -dr r.o | head -20; readelf -SW r.o; size r.o; strings r.o | head -3; c++filt _ZNSt6vectorIiSaIiEE9push_backERKi; strip -g r.o -o stripped.o; objcopy -O binary -j .text r.o text; addr2line -f -e a.out 0x700; ranlib liblibrary.a; ar tv liblibrary.a | cut -d" " -f 1-3',
  Fortran: 'gfortran -O2 hello.f90 -o f && ./f && gfortran -c hello.f90 && gcc hello.o -lgfortran -o g && ./g; gcc -c hello.f90 -o h.o; gfortran unfinished.f90; echo $?',
  'other names': 'c89 -c library.c; c99 -c library.c; c++ -c b.cc; cpp library.c',
};

const failures = await compareWithEmulated({
  out, wanted,
  packages: ['g++', 'gfortran'],
  programs: ['/usr/bin/gcc', '/usr/libexec/gcc/*/*/cc1plus', '/usr/libexec/gcc/*/*/f951'],
  sources: SOURCES,
  cases: CASES,
  shell: (command) => command.replace(/\b(gcc|g\+\+|gfortran) (?=-|\w+\.(c|cc|f90))/g, '$1 -frandom-seed=1 '),
  sameOutput: (output) => output.replace(/\/tmp\/cc\w{6}/g, '/tmp/cc'),
});
process.exit(failures ? 1 : 0);
