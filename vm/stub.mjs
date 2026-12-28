const SECTION = 'client-ide.module';
const [CUSTOM, IMPORT, MEMORY] = [0, 2, 5];
const HEADER_SIZE = 8;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function numberAt(bytes, start) {
  let value = 0;
  for (let at = start, factor = 1; ; at++, factor *= 128) {
    value += (bytes[at] & 0x7f) * factor;
    if (!(bytes[at] & 0x80)) return { value, end: at + 1 };
  }
}

function encoded(number) {
  const bytes = [];
  for (let rest = number; ; ) {
    const low = rest % 128;
    rest = Math.floor(rest / 128);
    bytes.push(rest ? low | 0x80 : low);
    if (!rest) return bytes;
  }
}

function* sectionsOf(bytes) {
  for (let at = HEADER_SIZE; at < bytes.length; ) {
    const { value: size, end: start } = numberAt(bytes, at + 1);
    yield { id: bytes[at], from: at, start, end: start + size };
    at = start + size;
  }
}

export const isModule = (bytes) => bytes[0] === 0 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d;

export function stubOf(module, address) {
  const name = encoder.encode(SECTION);
  const content = [...encoded(name.length), ...name, ...encoder.encode(address)];
  const described = [...sectionsOf(module)].filter(({ id }) => id === IMPORT || id === MEMORY).flatMap(({ from, end }) => [...module.subarray(from, end)]);
  return Uint8Array.from([...module.subarray(0, HEADER_SIZE), CUSTOM, ...encoded(content.length), ...content, ...described]);
}

export function addressIn(stub) {
  const [first] = sectionsOf(stub);
  if (first?.id !== CUSTOM) return undefined;
  const { value: length, end: start } = numberAt(stub, first.start);
  if (decoder.decode(stub.subarray(start, start + length)) !== SECTION) return undefined;
  return decoder.decode(stub.subarray(start + length, first.end));
}
