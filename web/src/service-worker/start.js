const address = (name) => (import.meta.env.DEV ? `/src/service-worker/${name}.js` : `/${name}-worker.js`);

async function start(name) {
  await navigator.serviceWorker.register(address(name), { type: 'module', scope: '/' });
  if (navigator.serviceWorker.controller) return;
  await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
}

const started = new Map();

export function startWorker(name) {
  if (!started.has(name)) started.set(name, start(name));
  return started.get(name);
}
