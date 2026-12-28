import { createHash } from 'node:crypto';
import { WebSocketServer } from 'ws';

const PATH = /^\/api\/live\/([\w-]{16,32})$/;
const MOST_ROOMS = 200;
const MOST_GUESTS = 12;
const LARGEST_FRAME = 2 ** 20;
const ALIVE_INTERVAL = 30_000;
const PEER_SIZE = 4;
const [ENDED, FULL, NOT_FOUND] = [4000, 4001, 4004];

const digest = (secret) => createHash('sha256').update(secret).digest('hex');

export function serveLive(server) {
  const rooms = new Map();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: LARGEST_FRAME + PEER_SIZE });

  const host = (socket, name, owner) => {
    const current = rooms.get(name);
    if (current ? current.owner !== owner : rooms.size >= MOST_ROOMS) return socket.close(FULL);
    current?.host.close(ENDED);
    const room = { host: socket, owner, guests: new Map(), next: 1 };
    rooms.set(name, room);
    socket.on('message', (data, isBinary) => {
      if (isBinary && data.length > PEER_SIZE) room.guests.get(data.readUInt32LE(0))?.send(data.subarray(PEER_SIZE));
    });
    return socket.on('close', () => {
      if (rooms.get(name) === room) rooms.delete(name);
      room.guests.forEach((guest) => guest.close(ENDED));
    });
  };

  const join = (socket, name) => {
    const room = rooms.get(name);
    if (!room) return socket.close(NOT_FOUND);
    if (room.guests.size >= MOST_GUESTS) return socket.close(FULL);
    const peer = room.next++;
    const prefix = Buffer.alloc(PEER_SIZE);
    prefix.writeUInt32LE(peer);
    room.guests.set(peer, socket);
    room.host.send(JSON.stringify({ joined: peer }));
    socket.on('message', (data, isBinary) => isBinary && room.host.send(Buffer.concat([prefix, data])));
    return socket.on('close', () => {
      room.guests.delete(peer);
      room.host.send(JSON.stringify({ left: peer }));
    });
  };

  server.on('upgrade', (request, connection, head) => {
    const { pathname, searchParams } = new URL(request.url, 'http://localhost');
    const [, name] = PATH.exec(pathname) ?? [];
    if (!name) return;
    if (!URL.canParse(request.headers.origin) || new URL(request.headers.origin).host !== (request.headers['x-forwarded-host'] ?? request.headers.host)) {
      connection.destroy();
      return;
    }
    sockets.handleUpgrade(request, connection, head, (socket) => {
      socket.isAnswering = true;
      socket.on('pong', () => { socket.isAnswering = true; }).on('error', () => {});
      const secret = searchParams.get('host');
      if (secret) host(socket, name, digest(secret));
      else join(socket, name);
    });
  });

  setInterval(() => sockets.clients.forEach((socket) => {
    if (!socket.isAnswering) return socket.terminate();
    socket.isAnswering = false;
    return socket.ping();
  }), ALIVE_INTERVAL).unref();
}
