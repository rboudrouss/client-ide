import { Buffer } from '@jspm/core/nodelibs/buffer';
import { Duplex, Readable, Writable } from '@jspm/core/nodelibs/stream';

export function readFrom(stream, activity) {
  const reader = stream.getReader();
  let started = false;
  return {
    read() {
      if (started) return;
      started = true;
      const receive = () => (activity ? activity.track(reader.read()) : reader.read());
      const next = () => receive().then(({ done, value }) => {
        if (done) return this.push(null);
        started = this.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        return started && next();
      }, (error) => this.destroy(error));
      next();
    },
    cancel: () => reader.cancel().catch(() => {}),
  };
}

export function writeTo(stream) {
  const writer = stream.getWriter();
  return {
    write: (chunk, _, callback) => writer.write(new Uint8Array(chunk)).then(() => callback(), callback),
    final: (callback) => writer.close().then(() => callback(), () => callback()),
  };
}

export function readableFrom(stream, activity) {
  const { read, cancel } = readFrom(stream, activity);
  return new Readable({ read, destroy: (error, callback) => { cancel(); callback(error); } });
}

export const writableTo = (stream) => new Writable(writeTo(stream));

export function duplexFrom(readable, writable, activity) {
  const { read, cancel } = readFrom(readable, activity);
  return new Duplex({ read, ...writeTo(writable), destroy: (error, callback) => { cancel(); callback(error); } });
}
