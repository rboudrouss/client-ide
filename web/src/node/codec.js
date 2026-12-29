import encoded from 'client-ide-node/codec.wasm?url&inline';
import { Buffer } from './buffer.js';

let loaded;

function load() {
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(encoded.slice(encoded.indexOf(',') + 1), 'base64')));
  exports._initialize();
  const [input, output, capacity] = [exports.input(), exports.output(), exports.capacity()];
  const view = (start, size) => new Uint8Array(exports.memory.buffer, start, size);
  return {
    ...exports,
    capacity,
    view,
    give: (bytes) => view(input, capacity).set(bytes),
    taken: (size) => view(output, size),
    text(start) {
      const bytes = view(start);
      return new TextDecoder().decode(bytes.slice(0, bytes.indexOf(0)));
    },
    place(bytes) {
      const start = exports.allocate(bytes.length || 1);
      view(start, bytes.length).set(bytes);
      return start;
    },
  };
}

export const codec = () => loaded ??= load();

export function freeing(release) {
  const registry = new FinalizationRegistry((handle) => codec()[release](handle));
  return {
    own: (owner, handle) => registry.register(owner, handle, owner),
    disown: (owner) => registry.unregister(owner),
  };
}
