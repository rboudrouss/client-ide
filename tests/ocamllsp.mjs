import { join } from 'node:path';
import { startVm } from '../vm/vm.mjs';
import { createReport, startServer } from './lsp.mjs';

const PATH = '/opt/wasm/bin:/usr/bin:/bin';
const ROOT = '/tmp/project';
const URI = `file://${ROOT}/bin/main.ml`;

const [out] = process.argv.slice(2);
const { vm, check } = await startVm({
  out,
  mounts: { '/mnt/project': join(import.meta.dirname, 'ocaml/project') },
  packages: ['clang22', 'lld22', 'musl-dev', 'gcc', 'ocaml', 'dune'],
});
await check(`cp -r /mnt/project ${ROOT} && cd ${ROOT} && dune build`);
const text = (await check(`cat ${ROOT}/bin/main.ml`)).stdout;

const { test, exitCode } = createReport();
let server;
const mentions = (diagnostics, text) => diagnostics.some(({ message }) => message.includes(text)) || diagnostics;

await test('ocamllsp starts', async () => {
  server = await startServer(vm, '/opt/wasm/bin/ocamllsp', [], { cwd: ROOT, env: { PATH }, capabilities: { window: { workDoneProgress: true } } });
  return server.name === 'ocamllsp';
});
await test("a project's file has no error", async () => {
  await server.open(URI, 'ocaml', text);
  const diagnostics = await server.diagnostics(URI);
  return diagnostics.length === 0 || diagnostics;
});
await test('an error is reported', async () => {
  await server.change(URI, 'let x : int = true\n');
  return mentions(await server.diagnostics(URI), 'expected of type');
});
await test('completion', async () => {
  await server.change(URI, 'let y = List.fil\n');
  const { items } = await server.request('textDocument/completion', { textDocument: { uri: URI }, position: { line: 0, character: 16 } });
  return items.some(({ label }) => label === 'filter_map') || items;
});
await test('hover', async () => {
  await server.change(URI, 'let z = List.map succ\n');
  const { contents } = await server.request('textDocument/hover', { textDocument: { uri: URI }, position: { line: 0, character: 4 } });
  return contents.value.includes('int list -> int list') || contents;
});
await test('formatting', async () => {
  await check(`touch ${ROOT}/.ocamlformat`);
  await server.change(URI, 'let   x=1\n');
  const edits = await server.request('textDocument/formatting', { textDocument: { uri: URI }, options: { tabSize: 2, insertSpaces: true } });
  return edits.map(({ newText }) => newText).join('') === 'let x = 1\n' || edits;
});
await test('dune in watch mode reports the errors of other files', async () => {
  const dune = await vm.spawn('/bin/sh', ['-c', 'exec dune build --watch > /dev/null 2>&1'], { pty: false, cwd: ROOT, env: { PATH } });
  await check(`echo 'let x : int = true' > ${ROOT}/src/broken.ml`);
  const diagnostics = await server.diagnostics(`file://${ROOT}/src/broken.ml`);
  await dune.kill('SIGTERM');
  return mentions(diagnostics, 'expected of type');
});
await test('exit', async () => (await server.stop()) === 0);

await vm.stop();
process.exit(exitCode());
