const { access, mkdtemp } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { basename, dirname, join, relative } = require('node:path');
const { setTimeout } = require('node:timers/promises');
const vscode = require('vscode');

const OTHER_EXTENSION = 'KoichiSasada.vscode-rdbg';
const TERMINAL = 'Debugged Ruby';
const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;
const exists = (path) => access(path).then(() => true, () => false);

async function railsOf(file, workspace) {
  for (let directory = dirname(file); directory.startsWith(workspace); directory = dirname(directory)) {
    if (await exists(join(directory, 'bin/rails'))) return directory;
  }
  return undefined;
}

async function programOf(file, workspace) {
  const rails = await railsOf(file, workspace);
  const cwd = rails ?? workspace;
  const path = relative(cwd, file);
  if (/_spec\.rb$/.test(file)) return { cwd, command: 'rspec', args: [path] };
  if (!rails) return { cwd, command: 'ruby', script: path };
  return { cwd, command: 'bin/rails', args: /_test\.rb$/.test(file) ? ['test', path] : ['server'] };
}

async function resolveDebugConfiguration(folder, configuration) {
  const workspace = folder?.uri.fsPath ?? vscode.workspace.workspaceFolders[0].uri.fsPath;
  if (configuration.type) return { cwd: workspace, ...configuration };
  const document = vscode.window.activeTextEditor?.document;
  if (document?.languageId !== 'ruby') return null;
  await document.save();
  return { type: 'rdbg', request: 'launch', name: basename(document.fileName), internalConsoleOptions: 'neverOpen', ...await programOf(document.fileName, workspace) };
}

async function launch({ command = 'ruby', script, args = [], cwd, env = {} }) {
  const directory = await mkdtemp(join(tmpdir(), 'debug-'));
  const terminal = vscode.window.terminals.find(({ name, exitStatus }) => name === TERMINAL && !exitStatus) ?? vscode.window.createTerminal(TERMINAL);
  terminal.show(true);
  const variables = Object.entries(env).map(([name, value]) => `${name}=${value}`);
  const program = [...command.split(' '), ...script ? [script] : [], ...args];
  terminal.sendText(`cd ${quoted(cwd)} && env ${[...variables, 'sh', join(__dirname, 'rdbg.sh'), directory, ...program].map(quoted).join(' ')}`);
  const socket = join(directory, 'socket');
  while (!await exists(socket)) {
    if (terminal.exitStatus || await exists(join(directory, 'ended'))) throw new Error(`The debugger did not start: see the terminal "${TERMINAL}".`);
    await setTimeout(50);
  }
  return socket;
}

async function createDebugAdapterDescriptor({ configuration }) {
  if (configuration.request === 'launch') return new vscode.DebugAdapterNamedPipeServer(await launch(configuration));
  const [, host, port] = /^(?:(.+):)?(\d+)$/.exec(configuration.debugPort) ?? [];
  return port ? new vscode.DebugAdapterServer(Number(port), host) : new vscode.DebugAdapterNamedPipeServer(configuration.debugPort);
}

exports.activate = ({ subscriptions }) => {
  if (vscode.extensions.getExtension(OTHER_EXTENSION)) return;
  subscriptions.push(
    vscode.debug.registerDebugConfigurationProvider('rdbg', { resolveDebugConfiguration }),
    vscode.debug.registerDebugAdapterDescriptorFactory('rdbg', { createDebugAdapterDescriptor }),
  );
};
