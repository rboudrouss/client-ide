import { startWorker } from '../service-worker/start.js';
import { portsOrigin } from '../origins.js';

window.addEventListener('message', async ({ source, origin, data }) => {
  if (data !== 'connect' || source !== window.parent || portsOrigin(origin) !== window.location.origin) return;
  navigator.serviceWorker.addEventListener('message', ({ data: { request, answer } }) => source.postMessage({ request, answer }, origin, [answer]));
  await startWorker('ports');
  source.postMessage('ready', origin);
});
