import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import * as vscode from 'vscode';
import { registerCommand } from '../commands.js';
import { ENVIRONMENT } from '../environment.js';
import { PROJECT } from '../projects/current.js';
import { LANGUAGES } from './list.js';

const lastLineOf = (text) => text.trimEnd().split(/[\r\n]+/).at(-1);

async function installPackages(guest, packages, progress) {
  const vm = await guest;
  const { stdout, stderr, ended } = await vm.spawn('sh', ['-c', 'exec apk add "$@" 2>&1', 'sh', ...packages], { pty: false, env: ENVIRONMENT });
  stderr.cancel();
  let output = '';
  await stdout.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({
    write(text) {
      output += text;
      progress.report({ message: lastLineOf(output) });
    },
  }));
  const { code } = await ended;
  if (code !== 0) throw new Error(lastLineOf(output));
}

async function createExample(fs, { file, content, files }) {
  for (const [path, text] of Object.entries({ ...files, [file]: content })) {
    if (fs.exists(`/${path}`)) continue;
    await vscode.workspace.fs.writeFile(vscode.Uri.file(`${PROJECT}/${path}`), new TextEncoder().encode(text));
  }
  await vscode.window.showTextDocument(vscode.Uri.file(`${PROJECT}/${file}`));
}

async function addLanguage(guest, fs, language) {
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Adding ${language.name}` }, async (progress) => {
    if (language.packages.length) await installPackages(guest, language.packages, progress);
    for (const extension of language.extensions) {
      progress.report({ message: extension });
      await vscode.commands.executeCommand('workbench.extensions.installExtension', extension);
    }
  });
  await createExample(fs, language);
  const terminal = vscode.window.activeTerminal ?? vscode.window.createTerminal();
  terminal.show(true);
  terminal.sendText(language.run, false);
}

export function registerLanguageCommands(guest, fs) {
  registerCommand({ id: 'language.add', category: 'Languages', title: 'Add a Language...', menu: { id: MenuId.MenubarFileMenu, group: '2_open', order: 20 } }, async () => {
    const items = LANGUAGES.map((language) => ({ label: language.name, description: [...language.packages, ...language.extensions].join(', '), language }));
    const chosen = await vscode.window.showQuickPick(items, { title: 'Add a language', placeHolder: 'Installs its tools and its extension, and creates an example' });
    if (chosen) await addLanguage(guest, fs, chosen.language);
  });
}
