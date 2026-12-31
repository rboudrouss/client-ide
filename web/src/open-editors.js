import { getService, IStorageService } from '@codingame/monaco-vscode-api';
import * as vscode from 'vscode';

const DELAY = 300;

export async function rememberOpenEditors() {
  const storage = await getService(IStorageService);
  let waiting;
  vscode.window.tabGroups.onDidChangeTabs(() => {
    clearTimeout(waiting);
    waiting = setTimeout(() => storage.flush(), DELAY);
  });
}
