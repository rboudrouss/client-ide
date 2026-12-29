import { Action2, registerAction2 } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import * as vscode from 'vscode';

export const registerAction = ({ id, category, title, ...options }, run) => registerAction2(class extends Action2 {
  constructor() {
    super({ id, title: { value: title, original: title }, category: { value: category, original: category }, f1: true, ...options });
  }

  run = () => run().catch((error) => vscode.window.showErrorMessage(error.message));
});

export const registerCommand = ({ id, ...action }, run) => registerAction({ id: `client-ide.${id}`, ...action }, run);
