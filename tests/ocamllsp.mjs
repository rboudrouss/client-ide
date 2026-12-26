import { join } from 'node:path';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const { vm, check } = await startVm({
  out,
  mounts: { '/mnt/project': join(import.meta.dirname, 'ocaml/project') },
  packages: ['clang22', 'lld22', 'musl-dev', 'gcc', 'ocaml', 'dune'],
});
const PATH = '/opt/wasm/bin:/usr/bin:/bin';
const ROOT = '/tmp/project';
await check(`cp -r /mnt/project ${ROOT} && cd ${ROOT} && dune build`);

let received = Buffer.alloc(0);
const waiting = [];
const messages = [];
const server = await vm.spawn('/opt/wasm/bin/ocamllsp', [], { pty: false, cwd: ROOT, env: { PATH } });
const writer = server.stdin.getWriter();
const send = (message) => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }));
  return writer.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]));
};
server.stderr.pipeTo(new WritableStream({ write: (chunk) => { process.stderr.write(chunk); } }));
server.stdout.pipeTo(new WritableStream({
  write(chunk) {
    received = Buffer.concat([received, chunk]);
    for (;;) {
      const end = received.indexOf('\r\n\r\n');
      if (end < 0) return;
      const size = Number(/Content-Length: (\d+)/i.exec(received.toString('latin1', 0, end))[1]);
      if (received.length < end + 4 + size) return;
      const message = JSON.parse(received.toString('utf8', end + 4, end + 4 + size));
      received = received.subarray(end + 4 + size);
      messages.push(message);
      if (message.method && message.id !== undefined) send({ id: message.id, result: null });
      waiting.slice().forEach((check) => check());
    }
  },
}));

const receive = (matches) => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error('no answer')), 60_000);
  const check = () => {
    const index = messages.findIndex(matches);
    if (index < 0) return;
    clearTimeout(timeout);
    waiting.splice(waiting.indexOf(check), 1);
    resolve(messages.splice(index, 1)[0]);
  };
  waiting.push(check);
  check();
});
let requests = 0;
const request = async (method, params) => {
  const id = ++requests;
  await send({ id, method, params });
  const { result, error } = await receive((message) => message.id === id && !message.method);
  if (error) throw new Error(JSON.stringify(error));
  return result;
};

let failures = 0;
const test = async (name, action) => {
  const start = performance.now();
  const result = await action().catch((error) => error);
  if (result !== true) failures++;
  console.log(`${result === true ? 'ok  ' : 'FAIL'} ${name} (${((performance.now() - start) / 1000).toFixed(2)} s)`);
  if (result !== true) console.log(result);
};

const uri = `file://${ROOT}/bin/main.ml`;
const text = (await check(`cat ${ROOT}/bin/main.ml`)).stdout;
const diagnostics = async () => (await receive(({ method, params }) => method === 'textDocument/publishDiagnostics' && params.uri === uri)).params.diagnostics;
const change = (version, changed) => send({
  method: 'textDocument/didChange',
  params: { textDocument: { uri, version }, contentChanges: [{ text: changed }] },
});

await test('initialize', async () => {
  const { serverInfo } = await request('initialize', { processId: null, rootUri: `file://${ROOT}`, capabilities: { window: { workDoneProgress: true } } });
  await send({ method: 'initialized', params: {} });
  return serverInfo.name === 'ocamllsp';
});
await test("a project's file has no error", async () => {
  await send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'ocaml', version: 1, text } } });
  const found = await diagnostics();
  return found.length === 0 || found;
});
await test('an error is reported', async () => {
  await change(2, 'let x : int = true\n');
  const found = await diagnostics();
  return found.some(({ message }) => message.includes('expected of type')) || found;
});
await test('completion', async () => {
  await change(3, 'let y = List.fil\n');
  const { items } = await request('textDocument/completion', { textDocument: { uri }, position: { line: 0, character: 16 } });
  return items.some(({ label }) => label === 'filter_map') || items;
});
await test('hover', async () => {
  await change(4, 'let z = List.map succ\n');
  const { contents } = await request('textDocument/hover', { textDocument: { uri }, position: { line: 0, character: 4 } });
  return contents.value.includes('int list -> int list') || contents;
});
await test('dune in watch mode reports the errors of other files', async () => {
  const dune = await vm.spawn('/bin/sh', ['-c', 'exec dune build --watch > /dev/null 2>&1'], { pty: false, cwd: ROOT, env: { PATH } });
  await check(`echo 'let x : int = true' > ${ROOT}/src/broken.ml`);
  const { params } = await receive(({ method, params }) => method === 'textDocument/publishDiagnostics' && params.uri.endsWith('broken.ml'));
  await dune.kill('SIGTERM');
  return params.diagnostics.some(({ message }) => message.includes('expected of type')) || params;
});
await test('exit', async () => {
  await request('shutdown');
  await send({ method: 'exit' });
  const { code } = await server.ended;
  return code === 0 || code;
});

await vm.stop();
process.exit(failures ? 1 : 0);
