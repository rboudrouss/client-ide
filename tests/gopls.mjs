import { join } from 'node:path';
import { startVm } from '../vm/vm.mjs';
import { createReport, startServer } from './lsp.mjs';

const PATH = '/opt/wasm/bin:/usr/bin:/bin';
const ROOT = '/tmp/project';
const URI = `file://${ROOT}/main.go`;

const [out] = process.argv.slice(2);
const { vm, check } = await startVm({ out, mounts: { '/mnt/project': join(import.meta.dirname, 'go/project') } });
await check(`cp -r /mnt/project ${ROOT}`);
const text = (await check(`cat ${ROOT}/main.go`)).stdout;

const { test, exitCode } = createReport();
let server;
const mentions = (diagnostics, text) => diagnostics.some(({ message }) => message.includes(text)) || diagnostics;

await test('gopls starts', async () => {
  server = await startServer(vm, '/opt/wasm/bin/gopls', [], { cwd: ROOT, env: { PATH, HOME: '/home/user' } });
  return server.name === 'gopls';
});
await test("a project's file has no error", async () => {
  await server.open(URI, 'go', text);
  const diagnostics = await server.diagnostics(URI);
  return diagnostics.length === 0 || diagnostics;
});
await test('an error is reported', async () => {
  await server.change(URI, text.replace('double(21)', 'double("21")'));
  return mentions(await server.diagnostics(URI), 'cannot use "21"');
});
await test('completion', async () => {
  await server.change(URI, text.replace('Println("Hello from Go", double(21))', 'Prin'));
  const { items } = await server.request('textDocument/completion', { textDocument: { uri: URI }, position: { line: 7, character: 9 } });
  return items.some(({ label }) => label === 'Printf') || items;
});
await test('hover', async () => {
  await server.change(URI, text);
  const { contents } = await server.request('textDocument/hover', { textDocument: { uri: URI }, position: { line: 7, character: 30 } });
  return contents.value.includes('func double(n int) int') || contents;
});
await test('formatting', async () => {
  await server.change(URI, text.replace('return 2 * n', 'return   2*n'));
  const edits = await server.request('textDocument/formatting', { textDocument: { uri: URI }, options: { tabSize: 4, insertSpaces: false } });
  return edits.length > 0 || edits;
});
await test('exit', async () => (await server.stop()) === 0);

await vm.stop();
process.exit(exitCode());
