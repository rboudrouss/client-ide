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
await test('dune builds a project', 'cp -r /mnt/project project && cd project && dune build ./bin/main.exe');
await test('the program runs', 'project/_build/default/bin/main.exe', `${2n * 7n * 3037000500n * 100000000n - 1n}\n`);
await test('dune used the WASI compilers', 'grep -q /opt/wasm/bin/ocamlopt.opt project/_build/trace.csexp');

await vm.stop();
process.exit(failures ? 1 : 0);
