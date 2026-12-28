import * as vscode from 'vscode';

const RELOAD = 'Reload';
const entryOf = (page) => page.querySelector('script[type=module]').getAttribute('src');
const current = entryOf(document);
let announced = false;

export async function announceNewVersion() {
  if (announced) return;
  announced = true;
  const answer = await vscode.window.showInformationMessage('A new version of this site is online. The one of this page may stop working.', RELOAD);
  if (answer) window.location.reload();
}

async function check() {
  if (document.hidden) return;
  const response = await fetch('/', { cache: 'no-cache' }).catch(() => undefined);
  if (!response?.ok) return;
  const online = new DOMParser().parseFromString(await response.text(), 'text/html');
  if (entryOf(online) !== current) await announceNewVersion();
}

export function watchVersion() {
  document.addEventListener('visibilitychange', check);
  window.addEventListener('vite:preloadError', announceNewVersion);
}
