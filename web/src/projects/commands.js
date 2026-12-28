import { Action2, MenuId, registerAction2 } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import * as vscode from 'vscode';
import { ENVIRONMENT } from '../environment.js';
import { deleteProject, listProjects } from '../storage.js';
import { createZip } from '../zip.js';
import { addressOf, isValidName, NAME, PROJECT } from './current.js';
import { linkTo, parseRepository } from './links.js';
import { addressOfRepository } from './open.js';

const CATEGORY = { value: 'Project', original: 'Project' };
const FILE_MENU_GROUP = '2_open';
const LARGEST_LINK = 60_000;
const NOT_SHARED = new Set(['.git', '.venv', '__pycache__', '_build', 'node_modules', 'target']);
const COMPILED = [[0x7f, 0x45, 0x4c, 0x46], [0x00, 0x61, 0x73, 0x6d], [0x21, 0x3c, 0x61, 0x72]];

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

function* filesOf(fs, isIncluded, directory = '') {
  for (const { name, type } of fs.readdir(directory || '/')) {
    const path = `${directory}/${name}`;
    if (!isIncluded(name)) continue;
    if (type === 'dir') yield* filesOf(fs, isIncluded, path);
    else if (type === 'file') yield { path: path.slice(1), mode: fs.stat(path).mode & 0o777, content: fs.readFile(path) };
  }
}

function save(blob, name) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

const pickFile = (accept) => new Promise((resolve) => {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept });
  input.onchange = () => resolve(input.files[0]);
  input.oncancel = () => resolve(undefined);
  input.click();
});

const goTo = (address) => window.location.assign(address);

export function registerProjectCommands(guest, fs) {
  const command = (id, title, run, order) => registerAction2(class extends Action2 {
    constructor() {
      super({
        id: `client-ide.project.${id}`,
        title: { value: title, original: title },
        category: CATEGORY,
        f1: true,
        menu: { id: MenuId.MenubarFileMenu, group: FILE_MENU_GROUP, order },
      });
    }

    run = () => run().catch((error) => vscode.window.showErrorMessage(error.message));
  });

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

  command('download', 'Download Project', async () => save(await createZip([...filesOf(fs, (name) => name !== '_build')]), `${NAME}.zip`), 14);

  command('share', 'Copy Link to Share', async () => {
    const files = [...filesOf(fs, (name) => !NOT_SHARED.has(name))].filter(({ content }) => !COMPILED.some((magic) => magic.every((byte, i) => content[i] === byte)));
    const link = await linkTo(files);
    if (link.length > LARGEST_LINK) throw new Error('This project is too large for a link. Push it to a Git repository and share ?open=owner/repository instead.');
    await navigator.clipboard.writeText(link);
    vscode.window.showInformationMessage(`A link that contains the ${files.length} files of the project is in the clipboard.`);
  }, 15);

  command('delete', 'Delete Project...', async () => {
    const name = await vscode.window.showQuickPick(await listProjects(), { title: 'Delete a project' });
    if (!name) return;
    const answer = await vscode.window.showWarningMessage(`Delete ${name} and all its files?`, { modal: true, detail: 'It exists only in this browser.' }, 'Delete');
    if (answer !== 'Delete') return;
    await deleteProject(name);
    if (name === NAME) goTo('/');
  }, 16);
}
