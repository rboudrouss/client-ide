import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import * as vscode from 'vscode';
import { registerCommand } from '../commands.js';
import { PROJECT } from '../projects/current.js';
import { installPackages } from './packages.js';
import { languageNamed, LANGUAGES } from './list.js';

async function createExample({ file, content, files }) {
  for (const [path, text] of Object.entries({ ...files, [file]: content })) {
    const uri = vscode.Uri.file(`${PROJECT}/${path}`);
    if (await vscode.workspace.fs.stat(uri).then(() => true, () => false)) continue;
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
  }
  await vscode.window.showTextDocument(vscode.Uri.file(`${PROJECT}/${file}`));
}

async function addLanguage(guest, language) {
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Adding ${language.name}` }, async (progress) => {
    await installPackages(await guest, language.packages, progress);
    for (const extension of language.extensions) {
      progress.report({ message: extension });
      await vscode.commands.executeCommand('workbench.extensions.installExtension', extension);
    }
  });
  await createExample(language);
  const terminal = vscode.window.activeTerminal ?? vscode.window.createTerminal();
  terminal.show(true);
  terminal.sendText(language.run, false);
}

export function registerLanguageCommands(guest) {
  registerCommand({ id: 'language.add', category: 'Languages', title: 'Add a Language...', menu: { id: MenuId.MenubarFileMenu, group: '2_open', order: 20 } }, async () => {
    const items = LANGUAGES.map((language) => ({ label: language.name, description: [...language.packages, ...language.extensions].join(', '), language }));
    const chosen = await vscode.window.showQuickPick(items, { title: 'Add a language', placeHolder: 'Installs its tools and its extension, and creates an example' });
    if (chosen) await addLanguage(guest, chosen.language);
  });
}

export async function addLanguageIfAsked(guest, { isNew }) {
  const language = languageNamed(new URLSearchParams(window.location.search).get('language'));
  if (!language || !isNew) return;
  await addLanguage(guest, language).catch((error) => vscode.window.showErrorMessage(`Adding ${language.name} failed: ${error.message}`));
}
