import { portsOrigin } from '../origins.js';

export const ORIGIN = portsOrigin(window.location.origin);
const PAGE = `${ORIGIN}/ports.html`;

export function connectPorts(onRequest) {
  const { promise, resolve } = Promise.withResolvers();
  const frame = Object.assign(document.createElement('iframe'), { src: PAGE, hidden: true });
  window.addEventListener('message', ({ source, origin, data }) => {
    if (source !== frame.contentWindow || origin !== ORIGIN) return;
    if (data === 'ready') resolve();
    else onRequest(data);
  });
  frame.addEventListener('load', () => frame.contentWindow.postMessage('connect', ORIGIN));
  document.body.append(frame);
  return promise;
}
