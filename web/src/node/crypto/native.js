import address from 'client-ide-node/keys.wasm?url';

let loaded;

function fetchNow(url) {
  const request = new XMLHttpRequest();
  request.open('GET', url, false);
  request.responseType = 'arraybuffer';
  request.send();
  return request.response;
}

function fillRandomly(bytes) {
  for (let start = 0; start < bytes.length; start += 65536) {
    const part = bytes.subarray(start, start + 65536);
    part.set(crypto.getRandomValues(new Uint8Array(part.length)));
  }
}

function load() {
  let exports;
  const view = (start, size) => new Uint8Array(exports.memory.buffer, start, size);
  const module = new WebAssembly.Module(fetchNow(new URL(address, import.meta.url)));
  ({ exports } = new WebAssembly.Instance(module, { 'client-ide': { random: (start, size) => fillRandomly(view(start, size)) } }));
  exports._initialize();
  return { ...exports, view };
}

const native = () => loaded ??= load();

export function withMemory(run) {
  const { allocate, release, view, ...functions } = native();
  const allocated = [];
  const room = (size) => {
    const start = allocate(size || 1);
    allocated.push(start);
    return start;
  };
  const place = (bytes) => {
    const start = room(bytes.length);
    view(start, bytes.length).set(bytes);
    return start;
  };
  const placeAll = (...all) => {
    const list = room(all.length * 8);
    const placed = all.flatMap((bytes) => (bytes ? [place(bytes), bytes.length] : [0, 0]));
    new Uint32Array(view(list).buffer, list, placed.length).set(placed);
    return list;
  };
  const taken = (start, size) => Uint8Array.from(view(start, size));
  try {
    return run(functions, { room, place, placeAll, taken });
  } finally {
    for (const start of allocated) {
      release(start);
    }
  }
}

export const nativeCipher = () => {
  const { input, output, capacity, view, ...functions } = native();
  const [to, from, size] = [input(), output(), capacity()];
  return { ...functions, capacity: size, give: (bytes) => view(to, size).set(bytes), taken: (length) => Uint8Array.from(view(from, length)) };
};

const registry = new FinalizationRegistry((handle) => native().cipher_close(handle));
export const ownCipher = (owner, handle) => registry.register(owner, handle, owner);
export function closeCipher(owner, handle) {
  registry.unregister(owner);
  native().cipher_close(handle);
}
