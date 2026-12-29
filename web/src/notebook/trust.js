import { NotebookEditor } from '@codingame/monaco-vscode-api/vscode/vs/workbench/contrib/notebook/browser/notebookEditor';
import * as vscode from 'vscode';
import { LIVE_SESSION } from '../live/address.js';
import { IS_EMBEDDED } from '../projects/current.js';
import { isInert } from './inert.js';

const confirm = NotebookEditor.prototype._confirmOpenOnWebHost;

NotebookEditor.prototype._confirmOpenOnWebHost = async function confirmIfActive(input) {
  if (vscode.workspace.isTrusted && !IS_EMBEDDED && !LIVE_SESSION) return;
  const { resource } = input;
  const content = resource.scheme === 'untitled' ? undefined : await vscode.workspace.fs.readFile(resource);
  if (content?.length && !isInert(new TextDecoder().decode(content))) await confirm.call(this, input);
};
