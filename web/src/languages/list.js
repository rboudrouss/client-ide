export const LANGUAGES = [
  {
    name: 'C#', packages: ['mono'], extensions: [], file: 'hello.cs', run: 'mcs hello.cs && mono hello.exe',
    content: 'using System;\n\nclass Hello\n{\n    static void Main() => Console.WriteLine("Hello from C#");\n}\n',
  },
  {
    name: 'Clojure', packages: ['clojure'], extensions: [], file: 'hello.clj', run: 'clojure -M hello.clj',
    content: '(println "Hello from Clojure")\n',
  },
  {
    name: 'Common Lisp', packages: ['sbcl'], extensions: [], file: 'hello.lisp', run: 'sbcl --script hello.lisp',
    content: '(format t "Hello from Common Lisp~%")\n',
  },
  {
    name: 'Crystal', packages: ['crystal'], extensions: ['crystal-lang-tools.crystal-lang'], file: 'hello.cr', run: 'crystal run hello.cr',
    content: 'puts "Hello from Crystal"\n',
  },
  {
    name: 'D', packages: ['ldc', 'gcc', 'zlib-dev'], extensions: [], file: 'hello.d', run: 'ldc2 -run hello.d',
    content: 'import std.stdio;\n\nvoid main() {\n    writeln("Hello from D");\n}\n',
  },
  {
    name: 'Elixir', packages: ['elixir'], extensions: [], file: 'hello.exs', run: 'elixir hello.exs',
    content: 'IO.puts("Hello from Elixir")\n',
  },
  {
    name: 'Erlang', packages: ['erlang28'], extensions: [], file: 'hello.erl', run: 'escript hello.erl',
    content: '#!/usr/bin/env escript\n\nmain(_) ->\n    io:format("Hello from Erlang~n").\n',
  },
  {
    name: 'Fortran', packages: ['gfortran'], extensions: ['fortran-lang.linter-gfortran'], file: 'hello.f90', run: 'gfortran hello.f90 -o hello-fortran && ./hello-fortran',
    content: 'program hello\n  implicit none\n  print *, "Hello from Fortran"\nend program hello\n',
  },
  {
    name: 'Gleam', packages: ['gleam', 'erlang28'], extensions: ['gleam.gleam'], file: 'hello_gleam/src/hello_gleam.gleam', run: '(cd hello_gleam && gleam run)',
    content: 'pub fn main() {\n  echo "Hello from Gleam"\n}\n',
    files: { 'hello_gleam/gleam.toml': 'name = "hello_gleam"\nversion = "1.0.0"\n' },
  },
  {
    name: 'Hare', packages: ['hare'], extensions: [], file: 'hello.ha', run: 'LD=/usr/bin/ld hare run hello.ha',
    content: 'use fmt;\n\nexport fn main() void = {\n\tfmt::println("Hello from Hare")!;\n};\n',
  },
  {
    name: 'Haskell', packages: ['ghc'], extensions: ['justusadam.language-haskell'], file: 'hello.hs', run: 'runghc hello.hs',
    content: 'main :: IO ()\nmain = putStrLn "Hello from Haskell"\n',
  },
  {
    name: 'Idris', packages: ['idris2'], extensions: [], file: 'Hello.idr', run: 'idris2 --exec main Hello.idr',
    content: 'module Hello\n\nmain : IO ()\nmain = putStrLn "Hello from Idris"\n',
  },
  {
    name: 'Janet', packages: ['janet'], extensions: ['janet-lang.vscode-janet'], file: 'hello.janet', run: 'janet hello.janet',
    content: '(print "Hello from Janet")\n',
  },
  {
    name: 'Java', packages: ['openjdk25'], extensions: ['redhat.java'], file: 'Hello.java', run: 'java Hello.java',
    content: 'public class Hello {\n    public static void main(String[] args) {\n        System.out.println("Hello from Java");\n    }\n}\n',
  },
  {
    name: 'Lua', packages: ['lua5.4'], extensions: ['sumneko.lua'], file: 'hello.lua', run: 'lua5.4 hello.lua',
    content: 'print("Hello from Lua")\n',
  },
  {
    name: 'Nim', packages: ['nim', 'gcc'], extensions: ['nimsaem.nimvscode'], file: 'hello.nim', run: 'nim r hello.nim',
    content: 'echo "Hello from Nim"\n',
  },
  {
    name: 'Octave', packages: ['octave'], extensions: [], file: 'hello.m', run: 'octave-cli hello.m',
    content: 'disp("Hello from Octave")\n',
  },
  {
    name: 'PARI/GP', packages: ['pari'], extensions: [], file: 'hello.gp', run: 'gp -q hello.gp < /dev/null',
    content: 'print("Hello from PARI/GP, where 2^64 + 1 = ", factor(2^64 + 1));\n',
  },
  {
    name: 'Perl', packages: ['perl'], extensions: ['richterger.perl'], file: 'hello.pl', run: 'perl hello.pl',
    content: 'use strict;\nuse warnings;\n\nprint "Hello from Perl\\n";\n',
  },
  {
    name: 'PHP', packages: ['php85'], extensions: ['bmewburn.vscode-intelephense-client'], file: 'hello.php', run: 'php85 hello.php',
    content: '<?php\n\necho "Hello from PHP\\n";\n',
  },
  {
    name: 'R', packages: ['R'], extensions: [], file: 'hello.R', run: 'Rscript hello.R',
    content: 'cat("Hello from R\\n")\n',
  },
  {
    name: 'Racket', packages: ['racket'], extensions: [], file: 'hello.rkt', run: 'racket hello.rkt',
    content: '#lang racket/base\n\n(displayln "Hello from Racket")\n',
  },
  {
    name: 'Rocq', packages: [], extensions: ['ejgallego.coq-lsp'], file: 'hello.v', run: 'apk add rocq && rocq compile hello.v',
    content: 'Theorem hello : forall n : nat, n + 0 = n.\nProof.\n  intros n.\n  induction n as [| n IH].\n  - reflexivity.\n  - simpl. rewrite IH. reflexivity.\nQed.\n',
  },
  {
    name: 'Ruby', packages: ['ruby'], extensions: [], file: 'hello.rb', run: 'ruby hello.rb',
    content: 'puts "Hello from Ruby"\n',
  },
  {
    name: 'Rust', packages: ['cargo', 'rust-src'], extensions: ['rust-lang.rust-analyzer'], file: 'hello-rust/src/main.rs', run: '(cd hello-rust && cargo run)',
    content: 'fn main() {\n    println!("Hello from Rust");\n}\n',
    files: { 'hello-rust/Cargo.toml': '[package]\nname = "hello-rust"\nversion = "0.1.0"\nedition = "2024"\n' },
  },
  {
    name: 'Scheme', packages: ['guile'], extensions: [], file: 'hello.scm', run: 'guile hello.scm',
    content: '(display "Hello from Scheme")\n(newline)\n',
  },
  {
    name: 'Shell', packages: ['shellcheck'], extensions: ['mads-hartmann.bash-ide-vscode'], file: 'hello.sh', run: 'sh hello.sh',
    content: '#!/bin/sh\necho "Hello from the shell"\n',
  },
  {
    name: 'SQL', packages: ['sqlite'], extensions: [], file: 'hello.sql', run: 'sqlite3 < hello.sql',
    content: `create table languages (name text);\ninsert into languages values ('SQL');\nselect 'Hello from ' || name from languages;\n`,
  },
  {
    name: 'Standard ML', packages: ['polyml'], extensions: [], file: 'hello.sml', run: 'poly --script hello.sml',
    content: 'val () = print "Hello from Standard ML\\n"\n',
  },
  {
    name: 'Tcl', packages: ['tcl'], extensions: [], file: 'hello.tcl', run: 'tclsh hello.tcl',
    content: 'puts "Hello from Tcl"\n',
  },
  {
    name: 'TypeScript', packages: [], extensions: [], file: 'hello.ts', run: 'node hello.ts',
    content: 'const language: string = "TypeScript";\nconsole.log(`Hello from ${language}`);\n',
  },
  {
    name: 'Typst', packages: ['typst'], extensions: ['myriad-dreamin.tinymist'], file: 'hello.typ', run: 'typst compile hello.typ',
    content: '= Hello from Typst\n\n$ sum_(k=1)^n k = (n (n + 1)) / 2 $\n',
  },
  {
    name: 'Vala', packages: ['vala', 'gcc', 'glib-dev'], extensions: [], file: 'hello.vala', run: 'vala hello.vala',
    content: 'void main() {\n    print("Hello from Vala\\n");\n}\n',
  },
  {
    name: 'Zig', packages: ['zig', 'zls'], extensions: ['ziglang.vscode-zig'], file: 'hello.zig', run: 'zig run hello.zig',
    content: 'const std = @import("std");\n\npub fn main() void {\n    std.debug.print("Hello from Zig\\n", .{});\n}\n',
  },
];

export const languageNamed = (name) => LANGUAGES.find((language) => language.name.toLowerCase() === name?.toLowerCase());
