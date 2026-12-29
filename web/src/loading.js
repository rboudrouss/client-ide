import { element } from './share/dom.js';

const screen = document.querySelector('#loading');

const REQUIRED = {
  'WebAssembly that waits for JavaScript (JSPI)': 'Suspending' in WebAssembly,
  'a private file system': Boolean(navigator.storage?.getDirectory),
  'service workers': 'serviceWorker' in navigator,
};

export const isStarting = () => screen.isConnected;
export const started = () => screen.remove();

function explain(...lines) {
  screen.classList.add('failed');
  screen.querySelector('div').replaceChildren(...lines.map((line) => element('p', {}, line)));
}

export function canStart() {
  const missing = Object.keys(REQUIRED).filter((feature) => !REQUIRED[feature]);
  if (!missing.length) return true;
  explain(`client-ide runs a Linux in this page, and this browser lacks what it needs: ${missing.join(', ')}.`, 'Recent versions of Chrome and Edge have it.');
  return false;
}

export function failed(error) {
  console.error(error);
  if (isStarting()) explain(`client-ide did not start: ${error.message}`, element('button', { onclick: () => window.location.reload() }, 'Reload'));
}
