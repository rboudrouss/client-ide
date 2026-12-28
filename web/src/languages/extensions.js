import * as vscode from 'vscode';
import { languagesOf } from './list.js';
import { installPackages, missingPackages } from './packages.js';

export async function installLanguagesOf(manifest, vm) {
  for (const { name, packages } of languagesOf(manifest)) {
    if (!(await missingPackages(vm, packages)).length) continue;
    const title = `Installing ${name} for ${manifest.displayName ?? manifest.name}`;
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, (progress) => installPackages(vm, packages, progress))
      .catch((error) => vscode.window.showErrorMessage(`${title} failed: ${error.message}`));
  }
}
