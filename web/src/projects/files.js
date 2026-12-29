import * as vscode from 'vscode';
import { PROJECT } from './current.js';

export async function readProjectFile(path) {
  return new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.file(`${PROJECT}/${path}`)));
}
