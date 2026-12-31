import { getService, IViewsService } from '@codingame/monaco-vscode-api';
import * as vscode from 'vscode';
import { PROJECT } from '../projects/current.js';
import { ERASE_LINE, INTERRUPT, isLineStarted, onDidStartProcess, onDidSubmitLine, processOf } from '../terminal.js';

const LONGEST_END = 3000;

const wait = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

async function stateOf(vm, terminal) {
  const pid = (await processOf(terminal))?.pid;
  if (!pid) return {};
  const { stdout } = await vm.exec('sh', ['-c', 'cat /proc/$1/stat; readlink /proc/$1/cwd', 'sh', String(pid)]);
  const [stat, directory] = stdout.split('\n');
  const [, , group, , , foreground] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return { isIdle: group === foreground, isInProject: directory === PROJECT };
}

let last;

async function interrupt(vm, terminal) {
  terminal.sendText(INTERRUPT, false);
  for (const start = Date.now(); Date.now() - start < LONGEST_END; await wait(50)) {
    const state = await stateOf(vm, terminal);
    if (state.isIdle) return state;
  }
  return {};
}

const isPaletteOpen = () => Boolean(document.activeElement?.closest('.quick-input-widget'));

export async function openFirstTerminal() {
  const opened = new Promise((resolve) => { const listener = vscode.window.onDidOpenTerminal(() => { listener.dispose(); resolve(); }); });
  await (await getService(IViewsService)).openView('terminal');
  if (!vscode.window.activeTerminal) await opened;
  if (!isPaletteOpen()) await vscode.commands.executeCommand('workbench.action.terminal.focus');
}

async function chooseTerminal(vm) {
  const active = vscode.window.activeTerminal;
  for (const terminal of new Set([last, active])) {
    if (!terminal || !vscode.window.terminals.includes(terminal)) continue;
    let state = await stateOf(vm, terminal);
    if (!state.isIdle && terminal === last) state = await interrupt(vm, terminal);
    if (state.isIdle) return { terminal, ...state };
  }
  return { terminal: vscode.window.createTerminal(), isInProject: true };
}

let proposal;
const propose = ({ terminal, command }) => terminal.sendText(`${ERASE_LINE}${command}`, false);

onDidSubmitLine(() => { proposal = undefined; });
onDidStartProcess(async (process) => {
  const current = proposal;
  if (!current) return;
  for (const start = Date.now(); Date.now() - start < LONGEST_END; await wait(50)) {
    if (await processOf(current.terminal) !== process) continue;
    const isAnother = current.process && current.process !== process;
    current.process = process;
    if (isAnother && proposal === current) propose(current);
    return;
  }
});

export async function proposeInTerminal(command) {
  if (!vscode.window.activeTerminal) await openFirstTerminal();
  const terminal = vscode.window.activeTerminal;
  terminal.show(true);
  if (await isLineStarted(terminal)) return;
  const current = { terminal, command };
  proposal = current;
  propose(current);
  processOf(terminal).then((process) => { current.process ??= process; });
}

export async function runInTerminal(vm, command) {
  const { terminal, isInProject } = await chooseTerminal(vm);
  last = terminal;
  terminal.show(true);
  terminal.sendText(`${ERASE_LINE}${isInProject ? '' : `cd ${PROJECT} && `}${command}`);
}
