const MACHINE_LOCK = 'client-ide-machine';
const HOST_LOCK = `${MACHINE_LOCK}/`;
const RESET = 'client-ide.reset';
const RESTART = 'client-ide.restart';

const forever = new Promise(() => {});

const hold = (name, options = {}) => new Promise((resolve) => {
  navigator.locks.request(name, options, (lock) => {
    resolve(Boolean(lock));
    return lock ? forever : undefined;
  });
});

const tellServiceWorker = (message, port) => navigator.serviceWorker.controller.postMessage(message, [port]);

function ownClientId() {
  const { port1, port2 } = new MessageChannel();
  tellServiceWorker({}, port2);
  return new Promise((resolve) => { port1.onmessage = ({ data }) => resolve(data); });
}

async function hostMachine() {
  await hold(HOST_LOCK + await ownClientId());
  const worker = new Worker(new URL('./machine.worker.js', import.meta.url), { type: 'module', name: 'machine' });
  worker.postMessage({ start: { isReset: Boolean(localStorage.getItem(RESET)) } });
  localStorage.removeItem(RESET);
  navigator.serviceWorker.addEventListener('message', ({ data: { page }, ports: [port] }) => page && worker.postMessage({ ...page, port }, [port]));
  return (page, port) => worker.postMessage({ ...page, port }, [port]);
}

async function findHost() {
  const { held } = await navigator.locks.query();
  return held.find(({ name }) => name.startsWith(HOST_LOCK));
}

async function joinMachine() {
  let host;
  while (!(host = await findHost())) await new Promise((resolve) => { setTimeout(resolve, 50); });
  navigator.locks.request(host.name, { mode: 'shared' }, () => window.location.reload());
  return (page, port) => tellServiceWorker({ host: host.name.slice(HOST_LOCK.length), page }, port);
}

export async function openMachinePort(name) {
  const lock = `client-ide-page/${crypto.randomUUID()}`;
  new BroadcastChannel(RESTART).onmessage = () => window.location.reload();
  const [isHost] = await Promise.all([hold(MACHINE_LOCK, { ifAvailable: true }), hold(lock)]);
  const connect = await (isHost ? hostMachine() : joinMachine());
  const { port1, port2 } = new MessageChannel();
  connect({ name, lock }, port2);
  return port1;
}

export function resetMachine() {
  localStorage.setItem(RESET, 'yes');
  new BroadcastChannel(RESTART).postMessage('restart');
  window.location.reload();
}
