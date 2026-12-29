import { Buffer } from './buffer.js';
import { Duplex, Readable, Writable } from '@jspm/core/nodelibs/stream';

export function readFrom(stream, activity) {
  const reader = stream.getReader();
  let started = false;
  let isWaiting = false;
  let isReferenced = true;
  let release = () => {};
  const hold = () => {
    release();
    release = activity && isWaiting && isReferenced ? activity.hold() : () => {};
  };
  const wait = (waiting) => {
    isWaiting = waiting;
    hold();
  };
  return {
    read() {
      if (started) return;
      started = true;
      const receive = () => {
        wait(true);
        return reader.read().finally(() => wait(false));
      };
      const next = () => receive().then(({ done, value }) => {
        if (done) return this.push(null);
        started = this.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        return started && next();
      }, (error) => this.destroy(error));
      next();
    },
    cancel: () => reader.cancel().catch(() => {}),
    refer(isWanted) {
      isReferenced = isWanted;
      hold();
    },
  };
}

function withReferences(stream, refer) {
  const referring = (isWanted) => () => {
    refer(isWanted);
    return stream;
  };
  return Object.assign(stream, { ref: referring(true), unref: referring(false) });
}

export function writeTo(stream) {
  const writer = stream.getWriter();
  return {
    write: (chunk, _, callback) => writer.write(new Uint8Array(chunk)).then(() => callback(), callback),
    final: (callback) => writer.close().then(() => callback(), () => callback()),
  };
}

export function readableFrom(stream, activity) {
  const { read, cancel, refer } = readFrom(stream, activity);
  return withReferences(new Readable({ read, destroy: (error, callback) => { cancel(); callback(error); } }), refer);
}

export const writableTo = (stream) => new Writable(writeTo(stream));

export function duplexFrom(readable, writable, activity) {
  const { read, cancel, refer } = readFrom(readable, activity);
  return withReferences(new Duplex({ read, ...writeTo(writable), destroy: (error, callback) => { cancel(); callback(error); } }), refer);
}
