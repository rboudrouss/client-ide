import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import * as vscode from 'vscode';
import { registerCommand } from './commands.js';
import { HOME } from './environment.js';
import { resetAtNextStart } from './guest.js';

const LOW = 2 ** 29;
const CHECK_INTERVAL = 30_000;
const FREE_SPACE = 'Free Space...';
const CACHES = {
  'Packages of npm': [`${HOME}/.npm`],
  'Packages of Go': [`${HOME}/go/pkg/mod`],
  'Packages of Cargo': [`${HOME}/.cargo/registry`],
  'Packages of Maven and Gradle': [`${HOME}/.m2`, `${HOME}/.gradle/caches`],
  'Packages of Alpine': ['/var/cache/apk'],
  'Compiled files and other caches': [`${HOME}/.cache`],
};
const WRITTEN = '/data/distros/alpine/upper';
const REMOVE = `
  for path do
    [ -d "${WRITTEN}$path" ] && cd "${WRITTEN}$path" && find . ! -type d ! -type c -print0 | (cd "$path" && xargs -0 -r rm -f)
  done
  sync
`;

export const readable = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);

async function measure(vm) {
  const paths = Object.values(CACHES).flat();
  const { stdout } = await vm.exec('sh', ['-c', `for path do echo "$(du -sk "${WRITTEN}$path" 2>/dev/null | cut -f1)"; done`, 'sh', ...paths], { user: 'root' });
  const sizes = new Map(stdout.split('\n').map((size, i) => [paths[i], Number(size) * 1024]));
  return Object.entries(CACHES)
    .map(([label, caches]) => ({ label, caches, size: caches.reduce((total, path) => total + sizes.get(path), 0) }))
    .filter(({ size }) => size > 2 ** 20);
}

async function describe() {
  const { usage } = await navigator.storage.estimate();
  return `this site uses ${readable(usage)} of the browser's storage`;
}

export function watchSpace(guest, project, files) {
  const firstChange = files.onDidChangeFile(() => {
    firstChange.dispose();
    navigator.storage.persist();
  });
  const warned = new Set();
  const warn = async (problem, message, action, run) => {
    if (warned.has(problem)) return;
    warned.add(problem);
    const answer = await vscode.window.showErrorMessage(message, action);
    if (answer) await run();
  };
  const freeSpace = () => vscode.commands.executeCommand('client-ide.machine.freeSpace');
  project.onFailure = async (error) => {
    await warn('project', `The last changes of the project are not saved in this browser: ${error?.message || 'its storage is full'}. They are saved again with the next change.`, FREE_SPACE, freeSpace);
    warned.delete('project');
  };

  registerCommand({ id: 'machine.freeSpace', category: 'Machine', title: FREE_SPACE, menu: { id: MenuId.MenubarFileMenu, group: '6_machine', order: 1 } }, async () => {
    const vm = await guest;
    const items = (await measure(vm)).map((cache) => ({ ...cache, description: readable(cache.size), picked: true }));
    if (!items.length) return void vscode.window.showInformationMessage(`There is no cache to empty: ${await describe()}. Projects, packages and extensions can also be removed.`);
    const chosen = await vscode.window.showQuickPick(items, { title: `Free space: ${await describe()}`, placeHolder: 'The caches to empty. They are filled again when needed.', canPickMany: true });
    if (!chosen?.length) return;
    const { exitCode, stderr } = await vm.exec('sh', ['-c', REMOVE, 'sh', ...chosen.flatMap(({ caches }) => caches)], { user: 'root' });
    if (exitCode !== 0) throw new Error(stderr);
    vscode.window.showInformationMessage(`${readable(chosen.reduce((total, { size }) => total + size, 0))} freed: ${await describe()}.`);
  });

  registerCommand({ id: 'machine.reset', category: 'Machine', title: 'Reset Machine...', menu: { id: MenuId.MenubarFileMenu, group: '6_machine', order: 2 } }, async () => {
    const answer = await vscode.window.showWarningMessage('Reset the machine?', { modal: true, detail: 'Installed packages and all files outside of the projects are deleted. The projects and the extensions stay.' }, 'Reset');
    if (answer !== 'Reset') return;
    resetAtNextStart();
    window.location.reload();
  });

  const check = async () => {
    const { usage, quota } = await navigator.storage.estimate();
    if (quota - usage < LOW) warn('storage', `The storage of this browser is almost full: ${await describe()}.`, FREE_SPACE, freeSpace);
  };
  setInterval(check, CHECK_INTERVAL);
  check();
  guest.then(({ diskFailed }) => diskFailed).then(() => warn('disk', "The disk of the machine can only be read, because the browser's storage was full. Free some of it, for example by deleting a project or the data of other sites, and reload.", 'Reload', () => window.location.reload()));
}
