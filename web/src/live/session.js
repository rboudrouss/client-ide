import { connectToMachine } from '../machine/connection.js';
import { concatenate } from '../network/bytes.js';
import { linkTo, LIVE_SESSION, newName, relayOf } from './address.js';
import { importKey, Line } from './line.js';
import { Tunnel } from './tunnel.js';

const [MACHINE, ROOM] = [0, -1];
const PEER_SIZE = 4;
const NOT_FOUND = 4004;
const FULL = 4001;

function openSocket(address) {
  const socket = new WebSocket(address);
  socket.binaryType = 'arraybuffer';
  return socket;
}

const opened = (socket) => new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('close', () => reject(new Error('The server of live sessions cannot be reached.')), { once: true });
});

function tunnelOver(key, transmit, isHost) {
  const line = new Line(key, transmit);
  const tunnel = new Tunnel((bytes) => line.send(bytes), isHost);
  line.deliver = (bytes) => tunnel.receive(bytes);
  return { line, tunnel };
}

export async function hostSession({ project, rights, onGuest, onEnded }) {
  const session = { room: newName(), key: crypto.getRandomValues(new Uint8Array(16)), project };
  const address = relayOf(session.room);
  address.searchParams.set('host', newName());
  const socket = openSocket(address);
  const key = await importKey(session.key);
  const guests = new Map();

  const join = (peer) => {
    const prefix = new Uint8Array(new Uint32Array([peer]).buffer);
    const { line, tunnel } = tunnelOver(key, (bytes) => socket.readyState === WebSocket.OPEN && socket.send(concatenate(prefix, bytes)), true);
    const machine = connectToMachine(project, rights);
    const { port1, port2 } = new MessageChannel();
    guests.set(peer, { line, leave: onGuest(port1), tunnel, machine });
    tunnel.carry(ROOM, port2);
    tunnel.carry(MACHINE, machine.port);
  };
  const leave = (peer) => {
    const { tunnel, machine, leave: left } = guests.get(peer);
    guests.delete(peer);
    tunnel.close();
    left();
    machine.close();
  };

  socket.onmessage = ({ data }) => {
    if (typeof data === 'string') {
      const { joined, left } = JSON.parse(data);
      return joined ? join(joined) : left && leave(left);
    }
    return guests.get(new DataView(data).getUint32(0, true))?.line.receive(new Uint8Array(data, PEER_SIZE));
  };
  await opened(socket);
  socket.onclose = () => {
    [...guests.keys()].forEach(leave);
    onEnded();
  };
  return { link: linkTo(session), end: () => socket.close() };
}

export async function joinSession() {
  const socket = openSocket(relayOf(LIVE_SESSION.room));
  const { line, tunnel } = tunnelOver(await importKey(LIVE_SESSION.key), (bytes) => socket.readyState === WebSocket.OPEN && socket.send(bytes), false);
  const [machine, room] = [new MessageChannel(), new MessageChannel()];
  tunnel.carry(MACHINE, machine.port1);
  tunnel.carry(ROOM, room.port1);
  socket.onmessage = ({ data }) => line.receive(new Uint8Array(data));
  const ended = new Promise((resolve) => {
    socket.onclose = ({ code }) => {
      tunnel.close();
      resolve(code === FULL ? 'This session is full.' : code === NOT_FOUND ? 'This session does not exist any more.' : 'The session has ended.');
    };
  });
  await opened(socket);
  return { port: machine.port2, room: room.port2, ended };
}
