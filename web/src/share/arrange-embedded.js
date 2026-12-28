import * as vscode from 'vscode';
import { originalAddress } from './embedded.js';

const SETTINGS = { 'workbench.activityBar.location': 'hidden', 'window.commandCenter': false, 'workbench.layoutControl.enabled': false, 'editor.minimap.enabled': false };

export async function arrangeEmbedded() {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1000);
  const command = { command: 'vscode.open', title: 'Open', arguments: [vscode.Uri.parse(originalAddress())] };
  Object.assign(item, { text: '$(link-external) Open in client-ide', command }).show();
  vscode.commands.executeCommand('workbench.action.closeSidebar');
  for (const [name, value] of Object.entries(SETTINGS)) await vscode.workspace.getConfiguration().update(name, value, vscode.ConfigurationTarget.Global);
}
