import { writeSharedAnswer } from '../node/shared-answer.js';
import { decode, encode } from './message.js';

const WINDOW = 2 ** 19;

export class Tunnel {
  #send;
  #channels = new Map();
  #next;

  constructor(send, isHost) {
    this.#send = send;
    this.#next = isHost ? 2 : 1;
  }

  carry = (channel, port) => this.#carryPort(channel, port);

  receive(bytes) {
    const transfer = [];
    const [channel, value] = decode(bytes, (item) => {
      const created = this.#restore(item);
      if (created) transfer.push(created);
      return created;
    });
    this.#channels.get(channel)?.(value, transfer);
  }

  close() {
    this.#channels.forEach((receive) => receive({ failure: 'the session has ended' }, []));
    this.#channels.clear();
  }

  #post(channel, value) {
    this.#send(encode([channel, value], (item) => this.#replace(item)));
  }

  #open() {
    const channel = this.#next;
    this.#next += 2;
    return channel;
  }

  #replace(item) {
    const kind = item instanceof MessagePort ? '$port' : item instanceof ReadableStream ? '$readable' : item instanceof WritableStream ? '$writable' : undefined;
    if (!kind) return undefined;
    const channel = this.#open();
    if (kind === '$port') this.#carryPort(channel, item);
    else if (kind === '$readable') this.#sendStream(channel, item);
    else this.#receiveStream(channel, item);
    return { [kind]: channel };
  }

  #restore(item) {
    if ('$port' in item) {
      const { port1, port2 } = new MessageChannel();
      this.#carryPort(item.$port, port1);
      return port2;
    }
    if (!('$readable' in item) && !('$writable' in item)) return undefined;
    const { readable, writable } = new TransformStream();
    if ('$readable' in item) this.#receiveStream(item.$readable, writable);
    else this.#sendStream(item.$writable, readable);
    return '$readable' in item ? readable : writable;
  }

  #carryPort(channel, port) {
    const waiting = new Map();
    port.onmessage = ({ data }) => {
      if (!data?.shared) return this.#post(channel, { data });
      const { shared, ...request } = data;
      const id = `shared ${this.#open()}`;
      waiting.set(id, shared);
      return this.#post(channel, { data: { ...request, id } });
    };
    this.#channels.set(channel, ({ data, failure }, transfer) => {
      if (failure) return;
      if (!waiting.has(data?.id)) {
        port.postMessage(data, transfer);
        return;
      }
      const { id, ...answer } = data;
      writeSharedAnswer(waiting.get(id), answer);
      waiting.delete(id);
    });
  }

  async #sendStream(channel, stream) {
    const reader = stream.getReader();
    let credit = WINDOW;
    let wake;
    this.#channels.set(channel, ({ received, cancelled, failure }) => {
      if (cancelled || failure) reader.cancel(failure).catch(() => {});
      credit += received ?? 0;
      wake?.();
    });
    try {
      for (;;) {
        while (credit <= 0) await new Promise((resolve) => { wake = resolve; });
        const { done, value } = await reader.read();
        if (done) break;
        credit -= value.byteLength;
        this.#post(channel, { chunk: value });
      }
      this.#post(channel, { ended: true });
    } catch (error) {
      this.#post(channel, { failure: error.message });
    }
    this.#channels.delete(channel);
  }

  #receiveStream(channel, stream) {
    const writer = stream.getWriter();
    const stop = () => {
      if (this.#channels.delete(channel)) this.#post(channel, { cancelled: true });
    };
    writer.closed.catch(stop);
    this.#channels.set(channel, ({ chunk, ended, failure }) => {
      if (chunk) writer.write(chunk).then(() => this.#post(channel, { received: chunk.byteLength }), () => {});
      else {
        this.#channels.delete(channel);
        if (ended) writer.close().catch(() => {});
        else writer.abort(new Error(failure)).catch(() => {});
      }
    });
  }
}
