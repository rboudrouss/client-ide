import { join } from 'node:path';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const SOURCES = 'src/evaluator.mli src/lexer.ml src/evaluator.ml';

const { vm, run } = await startVm({
  out,
  mounts: { '/mnt/project': join(import.meta.dirname, 'ocaml/project') },
  packages: ['clang22', 'lld22', 'musl-dev', 'gcc', 'ocaml', 'dune'],
});

let failures = 0;
const test = async (name, command, expected = '') => {
  const { exitCode, stdout, stderr, ms } = await run(command);
  const passed = exitCode === 0 && stdout === expected;
  if (!passed) failures++;
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name} (${(ms / 1000).toFixed(2)} s)`);
  if (!passed) console.log(`exit ${exitCode}\n${stdout}${stderr}`);
};

const build = (tools) => `
  mkdir -p build/src && cd build && cp /mnt/project/src/*.ml* /mnt/project/src/*.c src
  ${tools}/ocamllex.opt -q src/lexer.mll
  ${tools}/ocamldep.opt -I src src/*.ml src/*.mli > depend
  ${tools}/ocamlc.opt -I src -c src/stubs.c ${SOURCES} && mv stubs.o src
  ${tools}/ocamlopt.opt -g -S -I src -c ${SOURCES}
  ${tools}/ocamlc.opt -I src -a -o bytecode.cma src/lexer.cmo src/evaluator.cmo
  ${tools}/ocamlmklib.opt -o native src/lexer.cmx src/evaluator.cmx src/stubs.o
  ${tools}/ocamlobjinfo.opt src/evaluator.cmi src/evaluator.cmx bytecode.cma native.cmxa > info`;

await test('the WASI ocamlopt comes first', 'command -v ocamlopt', '/opt/wasm/bin/ocamlopt\n');
await test('emulated tools', `set -e; ${build('/usr/bin')}; mv ../build ../emulated`);
await test('WASI tools', `set -e; ${build('/opt/wasm/bin')}; mv ../build ../wasm`);
await test('same files', 'diff -r emulated wasm');
await test('a type error is reported', `echo 'let x : int = true' > bad.ml; ocamlopt -c bad.ml 2> error.txt; [ $? = 2 ] && grep -q 'expected of type' error.txt`);
await test('the WASI dune builds a project', 'cp -r /mnt/project project && cd project && dune build && mv _build/default ../dune-wasm');
await test('the same files as with the emulated one', 'cd project && rm -rf _build && /usr/bin/dune build && diff -r _build/default ../dune-wasm && rm -rf _build');
await test('dune exec runs the program', 'cd project && dune exec bin/main.exe', `${2n * 7n * 3037000500n * 100000000n - 1n}\n`);
await test('dune used the WASI compilers', 'grep -q /opt/wasm/bin/ocamlopt.opt project/_build/trace.csexp');
await test('dune watches the files and reports their errors to other programs', `
  cd project && dune build --watch > /dev/null 2>&1 &
  cd project
  until dune rpc ping > /dev/null 2>&1; do sleep 0.2; done
  echo 'let x : int = true' >> bin/main.ml
  for try in $(seq 50); do dune diagnostics 2>&1 | grep -q 'expected of type' && break; sleep 0.2; done
  [ $try -lt 50 ] && dune shutdown > /dev/null && wait && sed -i '$d' bin/main.ml`);
await test('dune fmt formats the files', `
  mkdir format && cd format && echo '(lang dune 3.0)' > dune-project && touch .ocamlformat && echo '(executable (name   a))' > dune && echo 'let   x=1' > a.ml
  dune fmt 2> /dev/null; dune fmt && cat a.ml dune`, 'let x = 1\n(executable\n (name a))\n');
await test('Ctrl-C stops dune and what it runs', `
  mkdir slow && cd slow && echo '(lang dune 3.0)' > dune-project && echo '(rule (alias default) (action (run sleep 100)))' > dune
  timeout -s INT 2 dune build > /dev/null 2>&1; [ $? = 130 ] && ! pgrep sleep`);

await vm.stop();
process.exit(failures ? 1 : 0);
