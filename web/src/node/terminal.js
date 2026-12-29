import { Buffer } from './buffer.js';
import { Readable, Writable } from '@jspm/core/nodelibs/stream';

const ESCAPE = '\u001b[';
const COLOR_DEPTH = 24;

const cursor = {
  cursorTo(x, y, callback = y) {
    return this.write(typeof y === 'number' ? `${ESCAPE}${y + 1};${x + 1}H` : `${ESCAPE}${x + 1}G`, typeof callback === 'function' ? callback : undefined);
  },
  moveCursor(dx, dy, callback) {
    const move = (count, forward, backward) => (count ? `${ESCAPE}${Math.abs(count)}${count > 0 ? forward : backward}` : '');
    return this.write(move(dx, 'C', 'D') + move(dy, 'B', 'A'), callback);
  },
  clearLine(direction, callback) {
    return this.write(`${ESCAPE}${{ '-1': 1, 0: 2, 1: 0 }[direction]}K`, callback);
  },
  clearScreenDown(callback) {
    return this.write(`${ESCAPE}0J`, callback);
  },
};

export function createOutput(fd, print, terminal) {
  const output = new Writable({
    decodeStrings: true,
    autoDestroy: false,
    emitClose: false,
    write: (chunk, _, callback) => {
      print(new Uint8Array(chunk));
      callback();
    },
  });
  output.destroy = () => output;
  output.end = (...given) => {
    const callback = given.find((value) => typeof value === 'function');
    if (given[0] != null && given[0] !== callback) output.write(given[0]);
    queueMicrotask(() => {
      output.emit('finish');
      callback?.();
    });
    return output;
  };
  Object.assign(output, { fd, print, isTTY: terminal?.tty[fd] ?? false, _type: terminal?.tty[fd] ? 'tty' : 'pipe', columns: 80 });
  if (!output.isTTY) return output;
  return Object.assign(output, cursor, {
    columns: terminal.columns,
    rows: terminal.rows,
    getWindowSize: () => [output.columns, output.rows],
    getColorDepth: () => COLOR_DEPTH,
    hasColors: (count = 16) => (typeof count === 'number' ? count : 16) <= 2 ** COLOR_DEPTH,
  });
}

export function createInput(parent, activity, terminal) {
  let release = () => {};
  const listen = (isListening) => {
    release();
    release = isListening ? activity.hold() : () => {};
    parent.readInput(isListening);
  };
  const input = new Readable({ highWaterMark: 0, read: () => listen(true) });
  const { pause } = input;
  Object.assign(input, {
    fd: 0,
    isTTY: terminal.tty[0],
    isRaw: false,
    pause() {
      listen(false);
      return pause.call(input);
    },
    setRawMode(isRaw) {
      input.isRaw = isRaw;
      parent.setRawMode(isRaw);
      return input;
    },
    ref: () => input,
    unref() {
      release();
      return input;
    },
    receive(bytes) {
      if (!bytes.length) listen(false);
      input.push(bytes.length ? Buffer.from(bytes) : null);
    },
  });
  if (!input.isTTY) delete input.setRawMode;
  return input;
}

export class ReadStream {}
export class WriteStream {}
for (const [type, name] of [[ReadStream, 'setRawMode'], [WriteStream, 'getWindowSize']]) {
  Object.defineProperty(type, Symbol.hasInstance, { value: (stream) => Boolean(stream?.isTTY && stream[name]) });
}
