const { execFile } = require('node:child_process');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { basename, dirname, extname, join } = require('node:path');
const { setTimeout } = require('node:timers/promises');
const { promisify } = require('node:util');
const vscode = require('vscode');
const ruby = require('./ruby.js');

const run = promisify(execFile);
const COMPILERS = {
  c: ['clang', '-g', '-O0', 'SOURCE', '-o', 'PROGRAM', '-lm'],
  cpp: ['clang++', '-g', '-O0', 'SOURCE', '-o', 'PROGRAM'],
  rust: ['rustc', '-g', 'SOURCE', '-o', 'PROGRAM'],
  zig: ['zig', 'build-exe', 'SOURCE', '-femit-bin=PROGRAM'],
};
const TERMINAL = 'Debugged Program';
const TERMINAL_DELAY = 20_000;
const terminals = new Map();

async function compile(document) {
  await document.save();
  const program = join(await mkdtemp(join(tmpdir(), 'debug-')), basename(document.fileName, extname(document.fileName)));
  const [command, ...args] = COMPILERS[document.languageId].map((part) => part.replace('SOURCE', document.fileName).replace('PROGRAM', program));
  const execution = new vscode.ShellExecution(command, args, { cwd: dirname(document.fileName) });
  const task = new vscode.Task({ type: 'shell' }, vscode.TaskScope.Workspace, `compile ${basename(document.fileName)}`, 'gdb', execution, '$gcc');
  task.presentationOptions = { reveal: vscode.TaskRevealKind.Silent, clear: true, showReuseMessage: false };
  const { promise: exitCode, resolve } = Promise.withResolvers();
  const ended = vscode.tasks.onDidEndTaskProcess((event) => { if (event.execution.task.name === task.name) resolve(event.exitCode); });
  await vscode.tasks.executeTask(task);
  const failed = await exitCode;
  ended.dispose();
  return failed ? undefined : program;
}

const inTerminal = ({ request, console: place }) => request === 'launch' && place !== 'internalConsole';

async function resolveDebugConfiguration(folder, configuration) {
  if (configuration.type) return { cwd: folder?.uri.fsPath, internalConsoleOptions: inTerminal(configuration) ? 'neverOpen' : 'openOnSessionStart', ...configuration };
  const document = vscode.window.activeTextEditor?.document;
  if (!COMPILERS[document?.languageId]) return null;
  const program = await compile(document);
  return program && { name: basename(document.fileName), type: 'gdb', request: 'launch', program, cwd: dirname(document.fileName), internalConsoleOptions: 'neverOpen' };
}

async function installGdb() {
  if (await run('which', ['gdb']).catch(() => undefined)) return;
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Installing gdb' }, () => run('apk', ['add', 'gdb']));
}

async function openTerminal(session) {
  const terminal = vscode.window.terminals.find(({ name, exitStatus }) => name === TERMINAL && !exitStatus) ?? vscode.window.createTerminal(TERMINAL);
  terminal.show(true);
  const directory = await mkdtemp(join(tmpdir(), 'debug-'));
  const description = join(directory, 'terminal');
  terminal.sendText(`clear; sh '${join(__dirname, 'terminal.sh')}' '${description}'`);
  for (const start = Date.now(); Date.now() - start < TERMINAL_DELAY; await setTimeout(50)) {
    const [pid, tty] = (await readFile(description, 'utf8').catch(() => '')).trim().split(' ');
    if (!tty) continue;
    await rm(directory, { recursive: true });
    terminals.set(session.id, Number(pid));
    return ['-iex', `set inferior-tty ${tty}`];
  }
  throw new Error('the terminal of the program does not start');
}

async function createDebugAdapterDescriptor(session) {
  await installGdb();
  const terminal = inTerminal(session.configuration) ? await openTerminal(session) : [];
  return new vscode.DebugAdapterExecutable('gdb', ['-q', '-iex', 'set debuginfod enabled off', ...terminal, '-i', 'dap']);
}

function closeTerminal({ id }) {
  if (!terminals.has(id)) return;
  process.kill(terminals.get(id));
  terminals.delete(id);
}

exports.activate = (context) => {
  ruby.activate(context);
  context.subscriptions.push(
    vscode.debug.registerDebugConfigurationProvider('gdb', { resolveDebugConfiguration }),
    vscode.debug.registerDebugAdapterDescriptorFactory('gdb', { createDebugAdapterDescriptor }),
    vscode.debug.onDidTerminateDebugSession(closeTerminal),
  );
};
