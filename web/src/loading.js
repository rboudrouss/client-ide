import { element } from './share/dom.js';

const screen = document.querySelector('#loading');

const RETRIES = 'retries';
const MOST_RETRIES = 3;
const REQUIRED = {
  'WebAssembly that waits for JavaScript (JSPI)': 'Suspending' in WebAssembly,
  'a private file system': Boolean(navigator.storage?.getDirectory),
  'service workers': 'serviceWorker' in navigator,
};

export const isStarting = () => screen.isConnected;
export const started = () => {
  sessionStorage.removeItem(RETRIES);
  screen.remove();
};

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

export function failedToLoad(error) {
  const retries = Number(sessionStorage.getItem(RETRIES));
  if (!(error instanceof TypeError) || !navigator.onLine || retries === MOST_RETRIES) return failed(error);
  sessionStorage.setItem(RETRIES, retries + 1);
  explain('A part of client-ide could not be downloaded. Trying again…');
  setTimeout(() => window.location.reload(), 1000 * 2 ** retries);
}
