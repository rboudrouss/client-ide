const url = import.meta.env.DEV ? '/src/service-worker/index.js' : '/service-worker.js';

export async function startServiceWorker() {
  await navigator.serviceWorker.register(url, { type: 'module', scope: '/' });
  if (navigator.serviceWorker.controller) return;
  await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
}
