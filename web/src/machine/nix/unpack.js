import wasm from 'unpack/unpack.wasm?url';

const OPENERS = { zstd: 'open_zstd', xz: 'open_xz' };

let module;
const compiled = () => module ??= WebAssembly.compileStreaming(fetch(wasm));

export const canUnpack = (compression) => compression in OPENERS;

export async function unpacking(compression) {
  let receiver;
  const { exports } = await WebAssembly.instantiate(await compiled(), {
    page: { emit: (data, size) => receiver.enqueue(new Uint8Array(exports.memory.buffer, data, size).slice()) },
  });
  exports._initialize();
  const capacity = exports.capacity();
  const unpacker = exports[OPENERS[compression]]();
  let isComplete = false;
  const push = (controller, part) => {
    receiver = controller;
    new Uint8Array(exports.memory.buffer, exports.input(), capacity).set(part);
    const status = exports.push(unpacker, part.length);
    if (status < 0) throw new Error(`the ${compression} data is damaged`);
    isComplete = status === 1;
  };
  return new TransformStream({
    transform(chunk, controller) {
      for (let start = 0; start < chunk.length; start += capacity) push(controller, chunk.subarray(start, start + capacity));
    },
    flush(controller) {
      if (compression === 'xz') push(controller, new Uint8Array(0));
      if (!isComplete) throw new Error(`the ${compression} data ends early`);
    },
  });
}
