import * as vscode from 'vscode';
import { join } from '@jspm/core/nodelibs/path';
import { runWithProgress } from '../languages/packages.js';
import { PROJECT } from '../projects/current.js';
import { projectEnvironment } from '../projects/environment.js';

export const installWith = (command) => async (vm, lacking) => {
  const action = 'Install and Run';
  if (await vscode.window.showInformationMessage('The packages of this project are not installed.', action) !== action) return false;
  for (const root of new Set(lacking)) {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Installing packages' },
      (progress) => runWithProgress(vm, command, { cwd: join(PROJECT, root), env: projectEnvironment() }, progress));
  }
  return true;
};
