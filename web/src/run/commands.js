import { KeyCode, KeyMod } from '@codingame/monaco-vscode-api/vscode/vs/base/common/keyCodes';
import { Codicon } from '@codingame/monaco-vscode-api/vscode/vs/base/common/codicons';
import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import { ContextKeyExpr } from '@codingame/monaco-vscode-api/vscode/vs/platform/contextkey/common/contextkey';
import { dirname, relative } from '@jspm/core/nodelibs/path';
import * as vscode from 'vscode';
import { registerCommand } from '../commands.js';
import { ENVIRONMENT } from '../environment.js';
import { LANGUAGES } from '../languages/list.js';
import { installPackages } from '../languages/packages.js';
import { TOOLKITS } from '../languages/toolkits.js';
import { isPage } from '../ports/pages.js';
import { openPage } from '../ports/ports.js';
import { PROJECT } from '../projects/current.js';
import { readProjectFile } from '../projects/files.js';
import { missingModules, proposeModules } from '../python/modules.js';
import { areAlike, commandFor, isBundled, isRunnable, moduleOf, programOf, RUNNABLE } from './programs.js';
import { runInTerminal } from './terminal.js';

const CAN_RUN = ContextKeyExpr.regex('resourceExtname', new RegExp(`^\\.(html?|svg|${RUNNABLE.join('|')})$`, 'i'));
const SHOWS_FILE = ContextKeyExpr.or(CAN_RUN, ContextKeyExpr.equals('activeEditor', 'workbench.editors.files.textFileEditor'));

const isMissing = async (vm, program) => (await vm.exec('sh', ['-c', 'command -v "$1"', 'sh', program], { env: ENVIRONMENT })).exitCode !== 0;

async function installFor(vm, command, file) {
  const program = programOf(command);
  if (!await isMissing(vm, program)) return;
  const language = [...LANGUAGES, ...TOOLKITS].find((known) => (known.name === 'LÖVE' ? program === 'love' : areAlike(known.file, file)));
  if (!language) return;
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Installing ${language.name}` },
    (progress) => installPackages(vm, language.tools ?? language.packages, progress));
}

async function completeModules(vm, command, file, text) {
  const python = programOf(command);
  const modules = await missingModules(vm, python, dirname(file), text, moduleOf(command));
  if (modules.length && await proposeModules(vm, modules, { python, action: 'Install and Run' })) await runInTerminal(vm, command);
}

async function runFile(guest) {
  const { document } = vscode.window.activeTextEditor ?? {};
  if (!document) throw new Error('No file is open.');
  if (document.isDirty) await document.save();
  const file = relative(PROJECT, document.uri.path);
  if (file.startsWith('..')) throw new Error(`${document.uri.path} is not in the project.`);
  const command = isRunnable(file) && (!isPage(file) || isBundled(document.getText())) && await commandFor(file, document.getText(), readProjectFile, { toWebAssembly: vscode.workspace.getConfiguration('run').get('toWebAssembly') });
  if (!command && isPage(file)) return void await openPage(guest, file);
  if (!command) throw new Error(`There is no known way to run ${file}.`);
  const vm = await guest;
  await installFor(vm, command, file);
  await runInTerminal(vm, command);
  if (areAlike(file, 'a.py')) await completeModules(vm, command, file, document.getText());
}

export function registerRunCommands(guest) {
  registerCommand({
    id: 'run.file',
    category: 'Run',
    title: 'Run File',
    icon: Codicon.play,
    precondition: SHOWS_FILE,
    keybinding: { weight: 300, primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyN, when: SHOWS_FILE },
    menu: { id: MenuId.EditorTitleRun, group: 'navigation', order: 0, when: CAN_RUN },
  }, () => runFile(guest));
}
