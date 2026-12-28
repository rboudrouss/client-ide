import * as current from '../projects/current.js';
import { element } from './dom.js';
import { readLink } from './link.js';
import styles from './embedded.css?inline';

const ORIGINAL = 'client-ide.embedded';

function standalone() {
  const address = new URL(window.location.href);
  address.searchParams.delete('embed');
  return address.href;
}

export const originalAddress = () => sessionStorage.getItem(ORIGINAL) ?? standalone();

function run() {
  sessionStorage.setItem(ORIGINAL, standalone());
  window.location.replace(current.runningAddress());
}

export async function showCover() {
  const { files = [], file, run: command, error } = await readLink(window.location.hash).catch((failure) => ({ error: failure.message })) ?? {};
  const shown = files.find(({ path }) => path === file) ?? files[0];
  const open = element('a', { href: standalone(), target: '_blank', rel: 'noopener' }, 'Open in client-ide');
  document.head.append(element('style', {}, styles));
  document.querySelector('#workbench').replaceChildren(element('div', { className: 'cover' },
    element('header', {},
      element('span', {}, shown?.path ?? 'client-ide'),
      !error && window.crossOriginIsolated && element('button', { onclick: run }, 'Run'),
      open),
    element('pre', {}, error ?? (shown ? new TextDecoder().decode(shown.content) : ''), command ? `\n\n$ ${command}` : '')));
}
