import * as vscode from 'vscode';

const ITEMS = {
  none: { icon: 'circle-outline', text: 'Nix Shell', tooltip: 'Load the development shell of the flake', command: 'client-ide.nix.load' },
  loading: { icon: 'loading~spin', text: 'Nix Shell', tooltip: 'The development shell is being loaded', command: 'client-ide.nix.showLog' },
  loaded: { icon: 'check', text: 'Nix Shell', tooltip: 'Terminals, tasks and extensions use the development shell of the flake', command: 'client-ide.nix.choose' },
  outdated: { icon: 'refresh', text: 'Reload Nix Shell', tooltip: 'The flake has changed since its development shell was loaded', command: 'client-ide.nix.load', background: 'statusBarItem.warningBackground' },
};

export function showShellStatus(shell, isShown) {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  const update = async () => {
    const { icon, text, tooltip, command, background } = ITEMS[shell.state];
    const name = shell.name && shell.name !== 'default' ? `: ${shell.name}` : '';
    Object.assign(item, { text: `$(${icon}) ${text}${name}`, tooltip, command, backgroundColor: background && new vscode.ThemeColor(background) });
    if (await isShown()) item.show();
    else item.hide();
  };
  shell.onDidChange(update);
  return update;
}
