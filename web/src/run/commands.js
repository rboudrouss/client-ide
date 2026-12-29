import { KeyCode, KeyMod } from '@codingame/monaco-vscode-api/vscode/vs/base/common/keyCodes';
import { Codicon } from '@codingame/monaco-vscode-api/vscode/vs/base/common/codicons';
import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import { ContextKeyExpr } from '@codingame/monaco-vscode-api/vscode/vs/platform/contextkey/common/contextkey';
import { relative } from '@jspm/core/nodelibs/path';
import * as vscode from 'vscode';
import { registerCommand } from '../commands.js';
import { ENVIRONMENT } from '../environment.js';
import { LANGUAGES } from '../languages/list.js';
import { installPackages } from '../languages/packages.js';
import { TOOLKITS } from '../languages/toolkits.js';
import { PROJECT } from '../projects/current.js';
import { readProjectFile } from '../projects/files.js';
import { areAlike, commandFor, isRunnable, programOf, RUNNABLE } from './programs.js';
import { runInTerminal } from './terminal.js';

const CAN_RUN = ContextKeyExpr.regex('resourceExtname', new RegExp(`^\\.(${RUNNABLE.join('|')})$`, 'i'));

const isMissing = async (vm, program) => (await vm.exec('sh', ['-c', 'command -v "$1"', 'sh', program], { env: ENVIRONMENT })).exitCode !== 0;

async function installFor(vm, command, file) {
  const program = programOf(command);
  if (!await isMissing(vm, program)) return;
  const language = [...LANGUAGES, ...TOOLKITS].find((known) => (known.name === 'LÖVE' ? program === 'love' : areAlike(known.file, file)));
  if (!language) return;
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Installing ${language.name}` },
    (progress) => installPackages(vm, language.tools ?? language.packages, progress));
}

async function runFile(guest) {
  const { document } = vscode.window.activeTextEditor ?? {};
  if (!document) throw new Error('No file is open.');
  if (document.isDirty) await document.save();
  const file = relative(PROJECT, document.uri.path);
  if (file.startsWith('..')) throw new Error(`${document.uri.path} is not in the project.`);
  if (!isRunnable(file)) throw new Error(`There is no known way to run ${file}.`);
  const vm = await guest;
  const command = await commandFor(file, document.getText(), readProjectFile);
  await installFor(vm, command, file);
  await runInTerminal(vm, command);
}

export function registerRunCommands(guest) {
  registerCommand({
    id: 'run.file',
    category: 'Run',
    title: 'Run File',
    icon: Codicon.play,
    precondition: CAN_RUN,
    keybinding: { weight: 200, primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyN, when: CAN_RUN },
    menu: { id: MenuId.EditorTitleRun, group: 'navigation', order: 0, when: CAN_RUN },
  }, () => runFile(guest));
}
