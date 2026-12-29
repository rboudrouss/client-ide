import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import * as vscode from 'vscode';
import { registerCommand } from '../commands.js';
import { ENVIRONMENT } from '../environment.js';
import { canOpenFolders, chooseFolder, forgetFolder } from '../folder/folder.js';
import { openSharePanel } from '../share/panel.js';
import { listProjects } from '../storage.js';
import { download } from './download.js';
import { addressOf, isValidName, NAME, PROJECT } from './current.js';
import { parseRepository } from './links.js';
import { addressOfRepository } from './open.js';

const FILE_MENU_GROUP = '2_open';

const IMPORT = `
  set -e
  archive=$(mktemp)
  work=$(mktemp -d)
  trap 'rm -rf "$archive" "$work"' EXIT
  cat > "$archive"
  case $1 in
    *.zip) unzip -q "$archive" -d "$work" ;;
    *) tar -xf "$archive" -C "$work" ;;
  esac
  root=$work
  if [ "$(ls -A "$work" | wc -l)" = 1 ] && [ -d "$work/$(ls -A "$work")" ]; then root=$work/$(ls -A "$work"); fi
  cp -R "$root/." .
`;

const pickFile = (accept) => new Promise((resolve) => {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept });
  input.onchange = () => resolve(input.files[0]);
  input.oncancel = () => resolve(undefined);
  input.click();
});

const goTo = (address) => window.location.assign(address);

export function registerProjectCommands(guest) {
  const command = (id, title, run, order) =>
    registerCommand({ id: `project.${id}`, category: 'Project', title, menu: { id: MenuId.MenubarFileMenu, group: FILE_MENU_GROUP, order } }, run);

  command('new', 'New Project...', async () => {
    const names = await listProjects();
    const name = await vscode.window.showInputBox({
      title: 'New project',
      prompt: 'Its name',
      validateInput: (value) => {
        if (names.includes(value)) return `${value} already exists`;
        return isValidName(value) ? undefined : 'Letters, digits and . _ - only';
      },
    });
    if (name) goTo(addressOf(name));
  }, 10);

  command('open', 'Open Project...', async () => {
    const name = await vscode.window.showQuickPick((await listProjects()).filter((project) => project !== NAME), { title: 'Open a project' });
    if (name) goTo(addressOf(name));
  }, 11);

  if (canOpenFolders) {
    command('folder', 'Open Folder of This Computer...', async () => {
      const name = await chooseFolder();
      if (name) goTo(addressOf(name));
    }, 11);
  }

  command('clone', 'Open Git Repository...', async () => {
    const text = await vscode.window.showInputBox({
      title: 'Open a Git repository',
      prompt: 'owner/repository on GitHub, or an https address',
      validateInput: (value) => (parseRepository(value) ? undefined : 'Not a repository'),
    });
    if (text) goTo(await addressOfRepository(parseRepository(text)));
  }, 12);

  command('import', 'Import Archive...', async () => {
    const file = await pickFile('.zip,.tar,.tar.gz,.tgz,.tar.bz2,.tar.xz');
    if (!file) return;
    const vm = await guest;
    const { exitCode, stderr } = await vm.exec('sh', ['-c', IMPORT, 'sh', file.name], { cwd: PROJECT, env: ENVIRONMENT, input: new Uint8Array(await file.arrayBuffer()) });
    if (exitCode !== 0) throw new Error(`${file.name}: ${stderr}`);
  }, 13);

  command('download', 'Download Project', async () => download(await (await guest).projectFiles(['_build'])), 14);

  command('share', 'Share...', openSharePanel, 15);

  command('delete', 'Delete Project...', async () => {
    const name = await vscode.window.showQuickPick(await listProjects(), { title: 'Delete a project' });
    if (!name) return;
    const answer = await vscode.window.showWarningMessage(`Delete ${name} and all its files?`, { modal: true, detail: 'It exists only in this browser.' }, 'Delete');
    if (answer !== 'Delete') return;
    await forgetFolder(name);
    await (await guest).deleteProject(name);
    if (name === NAME) goTo('/');
  }, 16);
}
