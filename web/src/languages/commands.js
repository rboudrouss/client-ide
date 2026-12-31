import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import * as vscode from 'vscode';
import { registerCommand } from '../commands.js';
import { repeated } from '../network/persistent-fetch.js';
import { isPage } from '../ports/pages.js';
import { openPage } from '../ports/ports.js';
import { PROJECT } from '../projects/current.js';
import { readProjectFile } from '../projects/files.js';
import { commandFor, isRunnable } from '../run/programs.js';
import { proposeInTerminal } from '../run/terminal.js';
import { installPackages } from './packages.js';
import { FRAMEWORKS } from './frameworks.js';
import { LANGUAGES } from './list.js';
import { languageNamed, TOOLKITS } from './toolkits.js';

async function exampleCommand({ file, content, tools, modules }) {
  const command = await commandFor(file, content, readProjectFile);
  if (modules) return `pip install '${modules.join("' '")}' && ${command}`;
  return tools ? `apk add ${tools.join(' ')} && ${command}` : command;
}

async function writeExample({ file, content, files }) {
  for (const [path, text] of Object.entries({ ...files, [file]: content })) {
    const uri = vscode.Uri.file(`${PROJECT}/${path}`);
    if (await vscode.workspace.fs.stat(uri).then(() => true, () => false)) continue;
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
  }
}

const openFile = (file) => vscode.commands.executeCommand('vscode.open', vscode.Uri.file(`${PROJECT}/${file}`));

function openOnceCreated(file) {
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.workspace.workspaceFolders[0], file));
  watcher.onDidCreate(() => {
    watcher.dispose();
    openFile(file);
  });
}

const INTERRUPTED = /Failed to fetch/;

const installExtension = (id) => repeated(() => vscode.commands.executeCommand('workbench.extensions.installExtension', id), (error) => INTERRUPTED.test(error.message));

async function installLanguage(guest, language) {
  if (!language.packages.length && !language.extensions.length) return;
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Adding ${language.name}` }, async (progress) => {
    await installPackages(await guest, language.packages, progress);
    for (const extension of language.extensions) {
      progress.report({ message: extension });
      await installExtension(extension);
    }
  });
}

export async function addLanguage(guest, language) {
  await installLanguage(guest, language);
  if (language.command) {
    openOnceCreated(language.file);
    return void proposeInTerminal(language.command);
  }
  await writeExample(language);
  if (!isPage(language.file) && isRunnable(language.file)) await proposeInTerminal(await exampleCommand(language));
  await openFile(language.file);
  if (isPage(language.file)) await openPage(guest, language.file);
}

const askFor = (guest, choices, title, placeHolder) => async () => {
  const items = choices.map((language) => ({ label: language.name, description: [...language.packages, ...language.modules ?? [], ...language.extensions].join(', '), language }));
  const chosen = await vscode.window.showQuickPick(items, { title, placeHolder });
  if (chosen) await addLanguage(guest, chosen.language);
};

export function registerLanguageCommands(guest) {
  const menu = (order) => ({ id: MenuId.MenubarFileMenu, group: '2_open', order });
  registerCommand({ id: 'language.add', category: 'Languages', title: 'Add a Language...', menu: menu(20) },
    askFor(guest, LANGUAGES, 'Add a language', 'Installs its tools and its extension, and creates an example'));
  registerCommand({ id: 'toolkit.add', category: 'Languages', title: 'Add a Graphical Toolkit...', menu: menu(21) },
    askFor(guest, TOOLKITS, 'Add a graphical toolkit', 'Installs it and creates an example that opens a window'));
  registerCommand({ id: 'framework.add', category: 'Languages', title: 'Add a Web Application...', menu: menu(22) },
    askFor(guest, FRAMEWORKS, 'Add a web application', 'Creates an example, and proposes the command that installs and starts it'));
}

export async function addLanguageIfAsked(guest, { isNew }) {
  const language = languageNamed(new URLSearchParams(window.location.search).get('language'));
  if (!language || !isNew) return;
  await addLanguage(guest, language).catch((error) => vscode.window.showErrorMessage(`Adding ${language.name} failed: ${error.message}`));
}
