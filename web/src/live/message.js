const LENGTH = 4;
const VIEWS = { Uint8Array, Int32Array, Uint32Array };

export function encode(value, replace) {
  const parts = [];
  const place = (bytes, type) => ({ $bytes: parts.push(bytes) - 1, type });
  const convert = (item) => {
    if (item === undefined) return { $undefined: true };
    if (item === null || typeof item !== 'object') return item;
    if (item instanceof ArrayBuffer) return place(new Uint8Array(item), 'ArrayBuffer');
    if (ArrayBuffer.isView(item)) return place(new Uint8Array(item.buffer, item.byteOffset, item.byteLength), item.constructor.name);
    if (Array.isArray(item)) return item.map(convert);
    return replace(item) ?? Object.fromEntries(Object.entries(item).map(([name, member]) => [name, convert(member)]));
  };
  const text = new TextEncoder().encode(JSON.stringify([convert(value), parts.map(({ length }) => length)]));
  const bytes = new Uint8Array(LENGTH + text.length + parts.reduce((size, { length }) => size + length, 0));
  new DataView(bytes.buffer).setUint32(0, text.length);
  bytes.set(text, LENGTH);
  let offset = LENGTH + text.length;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

export function decode(bytes, restore) {
  const start = LENGTH + new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
  const [value, lengths] = JSON.parse(new TextDecoder().decode(bytes.subarray(LENGTH, start)));
  let offset = start;
  const parts = lengths.map((length) => bytes.slice(offset, offset += length));
  const convert = (item) => {
    if (item === null || typeof item !== 'object') return item;
    if (Array.isArray(item)) return item.map(convert);
    if (item.$undefined) return undefined;
    if ('$bytes' in item) return item.type in VIEWS ? new VIEWS[item.type](parts[item.$bytes].buffer) : parts[item.$bytes].buffer;
    return restore(item) ?? Object.fromEntries(Object.entries(item).map(([name, member]) => [name, convert(member)]));
  };
  return convert(value);
}
