import { EXAMPLE } from '../example.js';
import { NOTEBOOK } from '../notebook/example.js';
import flake from './flake.nix?raw';
import page from './web/index.html?raw';
import script from './web/script.js?raw';
import style from './web/style.css?raw';

const ready = (name, id, file, content = EXAMPLE[file], others = []) =>
  ({ name, ids: [id], packages: [], extensions: [], file, content, files: Object.fromEntries(others.map((other) => [other, EXAMPLE[other]])), isReady: true });

export const LANGUAGES = [
  {
    name: 'Ada', ids: ['ada'], packages: ['gcc-gnat'], extensions: [], file: 'hello.adb',
    content: 'with Ada.Text_IO;\n\nprocedure Hello is\nbegin\n   Ada.Text_IO.Put_Line ("Hello from Ada");\nend Hello;\n',
  },
  {
    name: 'AWK', ids: ['awk'], packages: ['gawk'], extensions: [], file: 'hello.awk',
    content: 'BEGIN { print "Hello from AWK" }\n',
  },
  ready('C', 'c', 'hello.c'),
  ready('C++', 'cpp', 'hello.cpp', '#include <iostream>\n\nint main() {\n  std::cout << "Hello from C++\\n";\n}\n'),
  {
    name: 'C#', ids: ['csharp'], packages: ['mono'], extensions: [], file: 'hello.cs',
    content: 'using System;\n\nclass Hello\n{\n    static void Main() => Console.WriteLine("Hello from C#");\n}\n',
  },
  {
    name: 'Clojure', ids: ['clojure'], packages: ['clojure'], extensions: [], file: 'hello.clj',
    content: '(println "Hello from Clojure")\n',
  },
  {
    name: 'COBOL', ids: ['cobol', 'COBOL'], packages: ['gnucobol'], extensions: [], file: 'hello.cob',
    content: '       identification division.\n       program-id. hello.\n       procedure division.\n           display "Hello from COBOL".\n           stop run.\n',
  },
  {
    name: 'Common Lisp', ids: ['commonlisp', 'lisp'], packages: ['sbcl'], extensions: [], file: 'hello.lisp',
    content: '(format t "Hello from Common Lisp~%")\n',
  },
  {
    name: 'Crystal', ids: ['crystal'], packages: ['crystal'], extensions: ['crystal-lang-tools.crystal-lang'], file: 'hello.cr',
    content: 'puts "Hello from Crystal"\n',
  },
  {
    name: 'D', ids: ['d'], packages: ['ldc', 'gcc', 'zlib-dev'], extensions: [], file: 'hello.d',
    content: 'import std.stdio;\n\nvoid main() {\n    writeln("Hello from D");\n}\n',
  },
  {
    name: 'Elixir', ids: ['elixir'], packages: ['elixir'], extensions: [], file: 'hello.exs',
    content: 'IO.puts("Hello from Elixir")\n',
  },
  {
    name: 'Erlang', ids: ['erlang'], packages: ['erlang28'], extensions: [], file: 'hello.erl',
    content: '#!/usr/bin/env escript\n\nmain(_) ->\n    io:format("Hello from Erlang~n").\n',
  },
  {
    name: 'Fish', ids: ['fish'], packages: ['fish'], extensions: ['bmalehorn.vscode-fish'], file: 'hello.fish',
    content: 'set language Fish\necho "Hello from $language"\n',
  },
  {
    name: 'Fortran', ids: ['FortranFreeForm', 'fortran', 'fortran-modern'], packages: ['gfortran'], extensions: ['fortran-lang.linter-gfortran'], file: 'hello.f90',
    content: 'program hello\n  implicit none\n  print *, "Hello from Fortran"\nend program hello\n',
  },
  {
    name: 'Gleam', ids: ['gleam'], packages: ['gleam', 'erlang28'], extensions: ['gleam.gleam'], file: 'hello_gleam/src/hello_gleam.gleam',
    content: 'pub fn main() {\n  echo "Hello from Gleam"\n}\n',
    files: { 'hello_gleam/gleam.toml': 'name = "hello_gleam"\nversion = "1.0.0"\n' },
  },
  ready('Go', 'go', 'hello.go'),
  {
    name: 'Graphviz', ids: ['dot'], packages: ['graphviz'], extensions: [], file: 'hello.dot',
    content: 'digraph {\n  hello -> Graphviz\n}\n',
  },
  {
    name: 'Hare', ids: ['hare'], packages: ['hare'], extensions: [], file: 'hello.ha',
    content: 'use fmt;\n\nexport fn main() void = {\n\tfmt::println("Hello from Hare")!;\n};\n',
  },
  {
    name: 'Haskell', ids: ['haskell'], packages: ['ghc'], extensions: ['justusadam.language-haskell'], file: 'hello.hs',
    content: 'main :: IO ()\nmain = putStrLn "Hello from Haskell"\n',
  },
  {
    name: 'HTML', ids: ['html', 'css'], packages: [], extensions: [], file: 'index.html', content: page, isReady: true,
    files: { 'style.css': style, 'script.js': script },
  },
  {
    name: 'Idris', ids: ['idris'], packages: ['idris2'], extensions: [], file: 'Hello.idr',
    content: 'module Hello\n\nmain : IO ()\nmain = putStrLn "Hello from Idris"\n',
  },
  {
    name: 'Janet', ids: ['janet'], packages: ['janet'], extensions: ['janet-lang.vscode-janet'], file: 'hello.janet',
    content: '(print "Hello from Janet")\n',
  },
  {
    name: 'Java', ids: ['java'], packages: ['openjdk25'], extensions: ['redhat.java'], file: 'Hello.java',
    content: 'public class Hello {\n    public static void main(String[] args) {\n        System.out.println("Hello from Java");\n    }\n}\n',
  },
  ready('JavaScript', 'javascript', 'hello.js', 'console.log(`Hello from Node ${process.version}`);\n'),
  {
    name: 'Jupyter', ids: ['jupyter'], packages: ['py3-numpy', 'py3-matplotlib'], extensions: [], file: 'hello.ipynb',
    content: NOTEBOOK,
  },
  {
    name: 'Lua', ids: ['lua'], packages: ['lua5.4'], extensions: ['sumneko.lua'], file: 'hello.lua',
    content: 'print("Hello from Lua")\n',
  },
  {
    name: 'Nim', ids: ['nim'], packages: ['nim', 'gcc'], extensions: ['nimsaem.nimvscode'], file: 'hello.nim',
    content: 'echo "Hello from Nim"\n',
  },
  {
    name: 'Nix', ids: ['nix'], packages: [], extensions: [], file: 'flake.nix',
    content: flake,
  },
  ready('OCaml', 'ocaml', 'hello.ml', EXAMPLE['hello.ml'], ['dune-project', 'dune', '.ocamlformat']),
  {
    name: 'Octave', ids: ['octave', 'matlab'], packages: ['octave'], extensions: [], file: 'hello.m',
    content: 'disp("Hello from Octave")\n',
  },
  {
    name: 'PARI/GP', ids: ['pari', 'gp'], packages: ['pari'], extensions: [], file: 'hello.gp',
    content: 'print("Hello from PARI/GP, where 2^64 + 1 = ", factor(2^64 + 1));\n',
  },
  {
    name: 'Perl', ids: ['perl'], packages: ['perl'], extensions: ['richterger.perl'], file: 'hello.pl',
    content: 'use strict;\nuse warnings;\n\nprint "Hello from Perl\\n";\n',
  },
  {
    name: 'PHP', ids: ['php'], packages: ['php85', 'composer'], extensions: ['bmewburn.vscode-intelephense-client', 'xdebug.php-debug'], file: 'hello.php',
    content: '<?php\n\necho "Hello from PHP\\n";\n',
  },
  ready('Python', 'python', 'hello.py'),
  {
    name: 'R', ids: ['r'], packages: ['R'], extensions: [], file: 'hello.R',
    content: 'cat("Hello from R\\n")\n',
  },
  {
    name: 'Racket', ids: ['racket'], packages: ['racket'], extensions: [], file: 'hello.rkt',
    content: '#lang racket/base\n\n(displayln "Hello from Racket")\n',
  },
  {
    name: 'Raku', ids: ['raku'], packages: ['rakudo'], extensions: [], file: 'hello.raku',
    content: 'say "Hello from Raku";\n',
  },
  {
    name: 'Rocq', ids: ['coq', 'rocq'], packages: [], tools: ['rocq'], extensions: ['ejgallego.coq-lsp'], file: 'hello.v',
    content: 'Theorem hello : forall n : nat, n + 0 = n.\nProof.\n  intros n.\n  induction n as [| n IH].\n  - reflexivity.\n  - simpl. rewrite IH. reflexivity.\nQed.\n',
  },
  {
    name: 'Ruby', ids: ['ruby'], packages: ['ruby', 'ruby-bundler'], extensions: [], file: 'hello.rb',
    content: 'puts "Hello from Ruby"\n',
  },
  {
    name: 'Rust', ids: ['rust'], packages: ['cargo', 'rust-src', 'rustfmt', 'rust-clippy'], extensions: ['rust-lang.rust-analyzer'], file: 'hello-rust/src/main.rs',
    content: 'fn main() {\n    println!("Hello from Rust");\n}\n',
    files: { 'hello-rust/Cargo.toml': '[package]\nname = "hello-rust"\nversion = "0.1.0"\nedition = "2024"\n' },
  },
  {
    name: 'Scheme', ids: ['scheme'], packages: ['guile'], extensions: [], file: 'hello.scm',
    content: '(display "Hello from Scheme")\n(newline)\n',
  },
  {
    name: 'Shell', ids: ['shellscript'], packages: ['shellcheck'], extensions: ['mads-hartmann.bash-ide-vscode'], file: 'hello.sh',
    content: '#!/bin/sh\necho "Hello from the shell"\n',
  },
  {
    name: 'SQL', ids: ['sql'], packages: ['sqlite'], extensions: [], file: 'hello.sql',
    content: `create table languages (name text);\ninsert into languages values ('SQL');\nselect 'Hello from ' || name from languages;\n`,
  },
  {
    name: 'Standard ML', ids: ['sml'], packages: ['polyml'], extensions: [], file: 'hello.sml',
    content: 'val () = print "Hello from Standard ML\\n"\n',
  },
  {
    name: 'Tcl', ids: ['tcl'], packages: ['tcl'], extensions: [], file: 'hello.tcl',
    content: 'puts "Hello from Tcl"\n',
  },
  {
    name: 'TypeScript', ids: ['typescript'], packages: [], extensions: [], file: 'hello.ts', isReady: true,
    content: 'const language: string = "TypeScript";\nconsole.log(`Hello from ${language}`);\n',
  },
  {
    name: 'Typst', ids: ['typst'], packages: ['typst'], extensions: ['myriad-dreamin.tinymist'], file: 'hello.typ',
    content: '= Hello from Typst\n\n$ sum_(k=1)^n k = (n (n + 1)) / 2 $\n',
  },
  {
    name: 'Vala', ids: ['vala'], packages: ['vala', 'gcc', 'glib-dev'], extensions: [], file: 'hello.vala',
    content: 'void main() {\n    print("Hello from Vala\\n");\n}\n',
  },
  {
    name: 'Verilog', ids: ['verilog', 'systemverilog'], packages: ['iverilog'], extensions: [], file: 'hello.sv',
    content: 'module hello;\n  initial $display("Hello from Verilog");\nendmodule\n',
  },
  {
    name: 'Zig', ids: ['zig'], packages: ['zig', 'musl-dev', 'linux-headers'], extensions: ['ziglang.vscode-zig'], file: 'hello.zig',
    content: 'const std = @import("std");\n\npub fn main() void {\n    std.debug.print("Hello from Zig\\n", .{});\n}\n',
  },
];

const MOST_LANGUAGES = 4;

export function languagesOf({ publisher, name, contributes, activationEvents = [] }) {
  const id = `${publisher}.${name}`.toLowerCase();
  const named = LANGUAGES.filter(({ extensions }) => extensions.some((extension) => extension.toLowerCase() === id));
  if (named.length) return named;
  const activating = activationEvents.map((event) => /^onLanguage:(.+)/.exec(event)?.[1]).filter(Boolean);
  const mentioned = new Set([...(contributes?.languages ?? []).map((language) => language.id), ...activating]);
  return mentioned.size > MOST_LANGUAGES ? [] : LANGUAGES.filter(({ ids }) => ids.some((mention) => mentioned.has(mention)));
}
