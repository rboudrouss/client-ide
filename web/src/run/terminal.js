import * as vscode from 'vscode';
import { PROJECT } from '../projects/current.js';
import { processOf } from '../terminal.js';

const INTERRUPT = '\x03';
const ERASE_LINE = '\x15';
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

export function proposeInTerminal(command) {
  const terminal = vscode.window.activeTerminal ?? vscode.window.createTerminal();
  terminal.show(true);
  terminal.sendText(`${ERASE_LINE}${command}`, false);
}

export async function runInTerminal(vm, command) {
  const { terminal, isInProject } = await chooseTerminal(vm);
  last = terminal;
  terminal.show(true);
  terminal.sendText(`${ERASE_LINE}${isInProject ? '' : `cd ${PROJECT} && `}${command}`);
}
