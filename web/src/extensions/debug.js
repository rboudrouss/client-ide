import { isAbsolute, join } from '@jspm/core/nodelibs/path';
import { ExtHostDebugServiceBase } from '@codingame/monaco-vscode-api/vscode/vs/workbench/api/common/extHostDebugService';
import { DebugAdapterExecutable, DebugAdapterNamedPipeServer, DebugAdapterServer } from '@codingame/monaco-vscode-api/vscode/vs/workbench/api/common/extHostTypes';
import { AbstractDebugAdapter } from '@codingame/monaco-vscode-api/vscode/vs/workbench/contrib/debug/common/abstractDebugAdapter';

const HEADER_END = '\r\n\r\n';
const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;

class StreamAdapter extends AbstractDebugAdapter {
  #open;
  #output;
  #close;
  #received;

  constructor(open) {
    super();
    this.#open = open;
  }

  async startSession() {
    try {
      const { input, output, close } = await this.#open({ exit: (code) => this._onExit.fire(code), error: (error) => this._onError.fire(error) });
      this.#output = output;
      this.#close = close;
      input.on('data', (chunk) => this.#receive(chunk));
    } catch (error) {
      this._onError.fire(error);
    }
  }

  async stopSession() {
    await this.cancelPendingRequests();
    this.#close?.();
  }

  sendMessage(message) {
    const content = JSON.stringify(message);
    this.#output?.write(`Content-Length: ${Buffer.byteLength(content)}${HEADER_END}${content}`);
  }

  #receive(chunk) {
    this.#received = this.#received ? Buffer.concat([this.#received, chunk]) : Buffer.from(chunk);
    for (;;) {
      const end = this.#received.indexOf(HEADER_END);
      if (end < 0) return;
      const start = end + HEADER_END.length;
      const length = Number(/Content-Length: *(\d+)/i.exec(this.#received.toString('utf8', 0, end))?.[1]);
      if (this.#received.length < start + length) return;
      const message = this.#received.toString('utf8', start, start + length);
      this.#received = this.#received.subarray(start + length);
      if (message) this.acceptMessage(JSON.parse(message));
    }
  }
}

const connectTo = (startRuntime, ...address) => async ({ exit, error }) => {
  const { modules } = await startRuntime();
  const socket = modules.net.connect(...address);
  await new Promise((resolve, reject) => { socket.once('connect', resolve).once('error', reject); });
  socket.on('error', error).on('close', () => exit());
  return { input: socket, output: socket, close: () => socket.end() };
};

const start = (startRuntime, { command, args, options = {} }) => async ({ exit, error }) => {
  const { modules, process } = await startRuntime();
  const settings = { cwd: options.cwd, env: { ...process.env, ...options.env } };
  const adapter = command === 'node' ? modules.child_process.fork(args[0], args.slice(1), { ...settings, silent: true }) : modules.child_process.spawn(command, args, settings);
  adapter.on('error', error).on('exit', (code) => exit(code));
  adapter.stderr.resume();
  return { input: adapter.stdout, output: adapter.stdin, close: () => adapter.kill() };
};

function declaredAdapter(registry, type) {
  for (const { contributes, extensionLocation } of registry.getAllExtensionDescriptions()) {
    const { linux, ...common } = contributes?.debuggers?.find((candidate) => candidate.type === type && (candidate.program ?? candidate.linux?.program)) ?? {};
    const { program, args = [], runtime, runtimeArgs = [] } = { ...common, ...linux };
    if (!program) continue;
    const inExtension = (path) => (isAbsolute(path) ? path : join(extensionLocation.path, path));
    if (!runtime) return new DebugAdapterExecutable(inExtension(program), args);
    return new DebugAdapterExecutable(runtime.startsWith('./') ? inExtension(runtime) : runtime, [...runtimeArgs, inExtension(program), ...args]);
  }
  return undefined;
}

export function installDebugAdapters(startRuntime) {
  const { createDebugAdapter, $runInTerminal: runElsewhere } = ExtHostDebugServiceBase.prototype;
  const terminals = new Map();
  Object.assign(ExtHostDebugServiceBase.prototype, {
    createDebugAdapter(adapter, session) {
      if (adapter instanceof DebugAdapterExecutable) return new StreamAdapter(start(startRuntime, adapter));
      if (adapter instanceof DebugAdapterServer) return new StreamAdapter(connectTo(startRuntime, adapter.port, adapter.host ?? 'localhost'));
      if (adapter instanceof DebugAdapterNamedPipeServer) return new StreamAdapter(connectTo(startRuntime, adapter.path));
      return createDebugAdapter.call(this, adapter, session);
    },
    daExecutableFromPackage: ({ type }, registry) => declaredAdapter(registry, type),
    async $runInTerminal(request, session) {
      if (request.kind === 'external') return runElsewhere.call(this, request, session);
      const { title = 'Debug Process', cwd, env = {}, args, argsCanBeInterpretedByShell } = request;
      const service = this._extensionService._extHostTerminalService;
      let terminal = terminals.get(title);
      if (!terminal || terminal.exitStatus) {
        terminal = service.createTerminalFromOptions({ name: title }, { isFeatureTerminal: true });
        terminals.set(title, terminal);
      }
      terminal.show(true);
      const variables = Object.entries(env).map(([name, value]) => (value === null ? `-u ${name}` : `${name}=${quoted(value)}`));
      terminal.sendText([cwd && `cd ${quoted(cwd)} &&`, variables.length && `env ${variables.join(' ')}`, ...args.map((arg) => (argsCanBeInterpretedByShell ? arg : quoted(arg)))].filter(Boolean).join(' '));
      return terminal.processId;
    },
  });
}
