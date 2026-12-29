import * as vscode from 'vscode';
import { started } from '../loading.js';
import { element } from '../share/dom.js';
import { live } from './live.js';
import { JoinedRoom, ownName, rememberName } from './room.js';

export function showEnd(message) {
  started();
  const style = 'padding: 48px; color: #ccc; font: 15px system-ui, sans-serif';
  document.querySelector('#workbench').replaceChildren(element('p', { style }, `${message} `, element('a', { href: '/', style: 'color: #4daafc' }, 'Open client-ide')));
  return new Promise(() => {});
}

async function askName() {
  if (ownName()) return;
  rememberName(await vscode.window.showInputBox({ title: 'Live session', prompt: 'Your name, for the others', ignoreFocusOut: true }) ?? '');
}

export async function enterSession({ room, ended }) {
  await askName();
  live.enter(new JoinedRoom(room));
  const message = await ended;
  live.leave();
  const answer = await vscode.window.showWarningMessage(message, { modal: true, detail: 'The files you see are no longer connected to the project.' }, 'Join Again');
  if (answer) window.location.reload();
  else window.location.assign('/');
}
