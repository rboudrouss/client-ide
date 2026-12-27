export const EXAMPLE = {
  'README.md': `# client-ide

This window is VS Code. Its terminal is a Linux, and both run in this page: no server compiles or runs anything.

    make && ./hello          # C, with clang
    dune exec ./hello.exe    # OCaml
    python hello.py          # Python
    go run hello.go          # Go
`,
  'hello.c': `#include <stdio.h>

int main(void) {
  puts("Hello from C");
  return 0;
}
`,
  Makefile: `CFLAGS = -O2 -Wall

hello: hello.c
	$(CC) $(CFLAGS) $< -o $@
`,
  'dune-project': '(lang dune 3.0)\n',
  dune: '(executable\n (name hello))\n',
  '.ocamlformat': 'profile = default\n',
  'hello.ml': 'let () = print_endline "Hello from OCaml"\n',
  'hello.py': 'print("Hello from Python")\n',
  'hello.go': `package main

import "fmt"

func main() {
	fmt.Println("Hello from Go")
}
`,
};
