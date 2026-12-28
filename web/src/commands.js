import { Action2, registerAction2 } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import * as vscode from 'vscode';

export const registerCommand = ({ id, category, title, menu }, run) => registerAction2(class extends Action2 {
  constructor() {
    super({ id: `client-ide.${id}`, title: { value: title, original: title }, category: { value: category, original: category }, f1: true, menu });
  }

  run = () => run().catch((error) => vscode.window.showErrorMessage(error.message));
});
