import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import * as vscode from 'vscode';
import { registerCommand } from '../commands.js';
import { restartLanguageServers } from '../language-servers.js';
import { NAME, PROJECT } from '../projects/current.js';
import { changesShell } from './fingerprint.js';
import { FlakeView } from './flake-view.js';
import { showShellStatus } from './status.js';
import { provideNixTasks, runNix } from './tasks.js';

const FLAKE = vscode.Uri.file(`${PROJECT}/flake.nix`);
const REFUSED = `client-ide.nix.refused/${NAME}`;
const CATEGORY = 'Nix';
const SETTLE = 300;

const hasFlake = () => vscode.workspace.fs.stat(FLAKE).then(() => true, () => false);

async function applyEnvironment() {
  const unused = vscode.window.terminals.filter(({ state }) => !state.isInteractedWith);
  await Promise.all([vscode.commands.executeCommand('workbench.action.restartExtensionHost'), restartLanguageServers()]);
  await vscode.commands.executeCommand('workbench.action.terminal.new');
  unused.forEach((terminal) => terminal.dispose());
}

export function startNix(guest, machine, files, shell) {
  const load = async (name) => {
    await guest;
    await vscode.workspace.saveAll();
    try {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Nix shell', cancellable: true }, (progress, token) => shell.load(name, progress, token));
    } catch (error) {
      if (error instanceof vscode.CancellationError) return;
      if (await vscode.window.showErrorMessage(`The development shell cannot be loaded: ${error.message}`, 'Show Log')) shell.log.show();
      return;
    }
    localStorage.removeItem(REFUSED);
    await applyEnvironment();
  };
  const leave = async () => {
    await shell.leave();
    await applyEnvironment();
  };
  const update = async (...inputs) => runNix('flake update', inputs);

  const command = (id, title, run, menu) => registerCommand({ id: `nix.${id}`, category: CATEGORY, title, menu }, run);
  command('load', 'Load Development Shell', () => load(), { id: MenuId.MenubarFileMenu, group: '2_open', order: 22 });
  command('leave', 'Leave Development Shell', leave);
  command('showLog', 'Show Log', shell.log.show);
  command('build', 'Build', async () => runNix('build'));
  command('run', 'Run', async () => runNix('run'));
  command('check', 'Check Flake', async () => runNix('flake check'));
  command('format', 'Format', async () => runNix('fmt'));
  command('update', 'Update Inputs', () => update());
  command('choose', 'Choose What to Do With the Shell...', async () => {
    const choices = { Reload: () => load(), Leave: leave, 'Update Inputs': update, 'Open flake.nix': () => vscode.window.showTextDocument(FLAKE), 'Show Log': shell.log.show };
    const chosen = await vscode.window.showQuickPick(Object.keys(choices), { title: 'Development shell of the flake' });
    await choices[chosen]?.();
  });

  const onItem = (name, run) => vscode.commands.registerCommand(`client-ide.nix.item.${name}`, run);
  onItem('run', ({ output }) => runNix('run', [`.#${output}`]));
  onItem('build', ({ output }) => runNix('build', [`.#${output}`]));
  onItem('loadShell', ({ output }) => load(output));
  onItem('updateInput', ({ input }) => update(input));

  provideNixTasks(hasFlake);
  const view = new FlakeView(machine, shell.log);
  const showStatus = showShellStatus(shell, hasFlake);

  const ask = async () => {
    if (shell.state !== 'none' || localStorage.getItem(REFUSED) || !vscode.workspace.isTrusted) return;
    const refuse = 'Not for This Project';
    const answer = await vscode.window.showInformationMessage('This project has a Nix flake. Load its development shell? Its tools are downloaded, and the terminals, tasks and extensions use them.', 'Load', refuse);
    if (answer === 'Load') await load();
    if (answer === refuse) localStorage.setItem(REFUSED, 'yes');
  };
  let hadFlake = false;
  const show = async () => {
    const isFlake = await hasFlake();
    const isNew = isFlake && !hadFlake;
    hadFlake = isFlake;
    await vscode.commands.executeCommand('setContext', 'client-ide.hasFlake', isFlake);
    await showStatus();
    if (isNew) ask();
  };
  let settling;
  files.onDidChangeFile((changes) => {
    if (!changes.some(({ resource }) => changesShell(resource.path))) return;
    clearTimeout(settling);
    settling = setTimeout(async () => {
      await Promise.all([show(), shell.check()]);
      view.refresh();
    }, SETTLE);
  });
  vscode.workspace.onDidGrantWorkspaceTrust(() => hadFlake && ask());
  show();
}
