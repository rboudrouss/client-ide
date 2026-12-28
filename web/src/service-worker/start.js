const address = (name) => (import.meta.env.DEV ? `/src/service-worker/${name}.js` : `/${name}-worker.js`);

export async function startWorker(name) {
  await navigator.serviceWorker.register(address(name), { type: 'module', scope: '/' });
  if (navigator.serviceWorker.controller) return;
  await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
}
