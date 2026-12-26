const SEPARATOR = '\r\n\r\n';
const TIMEOUT = 120_000;

export async function startServer(vm, command, args, { cwd, env, root = cwd, capabilities = {} }) {
  let received = Buffer.alloc(0);
  const checks = new Set();
  const messages = [];
  const server = await vm.spawn(command, args, { pty: false, cwd, env });
  const writer = server.stdin.getWriter();
  const send = (message) => {
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }));
    return writer.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}${SEPARATOR}`), body]));
  };
  server.stderr.pipeTo(new WritableStream({ write: (chunk) => { process.stderr.write(chunk); } }));
  server.stdout.pipeTo(new WritableStream({
    write(chunk) {
      received = Buffer.concat([received, chunk]);
      for (;;) {
        const end = received.indexOf(SEPARATOR);
        if (end < 0) return;
        const start = end + SEPARATOR.length;
        const size = Number(/Content-Length: (\d+)/i.exec(received.toString('latin1', 0, end))[1]);
        if (received.length < start + size) return;
        const message = JSON.parse(received.toString('utf8', start, start + size));
        received = received.subarray(start + size);
        messages.push(message);
        if (message.method && message.id !== undefined) send({ id: message.id, result: null });
        checks.forEach((check) => check());
      }
    },
  }));

  const receive = (matches) => new Promise((resolve, reject) => {
    const check = () => {
      const index = messages.findIndex(matches);
      if (index < 0) return;
      clearTimeout(timeout);
      checks.delete(check);
      resolve(messages.splice(index, 1)[0]);
    };
    const timeout = setTimeout(() => {
      checks.delete(check);
      reject(new Error('no answer'));
    }, TIMEOUT);
    checks.add(check);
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
  const notify = (method, params) => send({ method, params });

  const versions = new Map();
  const { serverInfo } = await request('initialize', { processId: null, rootUri: `file://${root}`, capabilities });
  await notify('initialized', {});
  return {
    name: serverInfo.name,
    request,
    open(uri, languageId, text) {
      versions.set(uri, 1);
      return notify('textDocument/didOpen', { textDocument: { uri, languageId, version: 1, text } });
    },
    change(uri, text) {
      versions.set(uri, versions.get(uri) + 1);
      return notify('textDocument/didChange', { textDocument: { uri, version: versions.get(uri) }, contentChanges: [{ text }] });
    },
    async diagnostics(uri) {
      const { params } = await receive(({ method, params }) => method === 'textDocument/publishDiagnostics' && params.uri === uri
        && (!versions.has(uri) || params.version === undefined || params.version === versions.get(uri)));
      return params.diagnostics;
    },
    async stop() {
      await request('shutdown');
      await notify('exit');
      return (await server.ended).code;
    },
  };
}

export function createReport() {
  let failures = 0;
  const report = (name, seconds, result) => {
    if (result !== true) failures++;
    console.log(`${result === true ? 'ok  ' : 'FAIL'} ${name} (${seconds.toFixed(2)} s)`);
    if (result !== true) console.log(result);
  };
  const test = async (name, action) => {
    const start = performance.now();
    const result = await action().catch((error) => error);
    report(name, (performance.now() - start) / 1000, result);
  };
  return { report, test, exitCode: () => (failures ? 1 : 0) };
}
