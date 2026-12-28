import { websocketOver } from 'unkernel-source/core/ws.ts';

const bytesOf = async (data) => (typeof data === 'string' ? data : new Uint8Array(await new Response(data).arrayBuffer()));

async function relay(vm, { port, path, protocols, headers }, channel) {
  const socket = await websocketOver((number, options) => vm.connect(number, options), `ws://localhost:${port}${path}`, { protocols, headers: [['origin', `http://localhost:${port}`], ...headers] });
  let sending = Promise.resolve();
  channel.onmessage = ({ data: { data, close } }) => {
    sending = sending.then(async () => (close ? socket.close(...close) : socket.send(await bytesOf(data))));
  };
  channel.postMessage({ type: 'open', protocol: socket.protocol });
  for await (const data of socket.messages) channel.postMessage({ type: 'message', data });
  return socket.closed;
}

export function openSocket(vm, request) {
  const { port1, port2 } = new MessageChannel();
  relay(vm, request, port1)
    .catch(() => ({ code: 1006, reason: '', wasClean: false }))
    .then((details) => port1.postMessage({ type: 'close', ...details }));
  return port2;
}
