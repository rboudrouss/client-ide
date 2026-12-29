const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const END_SIZE = 22;
const MAX_COMMENT = 65_535;
const LOCAL_HEADER_SIZE = 30;
const STORED = 0;
const DEFLATED = 8;
const LOCAL_ENTRY = 0x04034b50;
const VERSION = 20;
const UTF8 = 0x0800;
const MADE_ON_UNIX = 3 << 8;
const REGULAR_FILE = 0o100000;

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});
const checksum = (bytes) => ~bytes.reduce((crc, byte) => CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8), -1) >>> 0;
const fields = (...values) => {
  const view = new DataView(new ArrayBuffer(values.reduce((total, [size]) => total + size, 0)));
  let offset = 0;
  for (const [size, value] of values) {
    if (size === 4) view.setUint32(offset, value, true);
    else view.setUint16(offset, value, true);
    offset += size;
  }
  return view.buffer;
};

function inflate(bytes) {
  const { readable, writable } = new DecompressionStream('deflate-raw');
  const writer = writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  return new Response(readable).bytes();
}

const inMemory = (bytes) => ({
  slice: (...range) => inMemory(bytes.slice(...range)),
  stream: () => new Response(bytes).body,
  arrayBuffer: () => new Response(bytes).arrayBuffer(),
});
const view = async (blob) => new DataView(await blob.arrayBuffer());

export class ZipArchive {
  #blob;
  #entries;

  constructor(blob, entries) {
    this.#blob = blob;
    this.#entries = entries;
  }

  static async open(content) {
    const blob = content instanceof Uint8Array ? inMemory(content) : content;
    const tail = await view(blob.slice(-END_SIZE - MAX_COMMENT));
    let end = tail.byteLength - END_SIZE;
    while (end >= 0 && tail.getUint32(end, true) !== END_OF_DIRECTORY) end--;
    if (end < 0) throw new Error('not a zip archive');
    const [size, start] = [tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)];
    const directory = await view(blob.slice(start, start + size));
    const entries = new Map();
    for (let offset = 0; offset < size && directory.getUint32(offset, true) === DIRECTORY_ENTRY;) {
      const [nameSize, extraSize, commentSize] = [28, 30, 32].map((field) => directory.getUint16(offset + field, true));
      const name = new TextDecoder().decode(new Uint8Array(directory.buffer, offset + 46, nameSize));
      entries.set(name, {
        method: directory.getUint16(offset + 10, true),
        size: directory.getUint32(offset + 20, true),
        mode: directory.getUint16(offset + 40, true) & 0o777,
        header: directory.getUint32(offset + 42, true),
      });
      offset += 46 + nameSize + extraSize + commentSize;
    }
    return new ZipArchive(blob, entries);
  }

  async* files(directory) {
    const bytes = new Uint8Array(await this.#blob.arrayBuffer());
    const headers = new DataView(bytes.buffer);
    for (const [name, { method, size, mode, header }] of this.#entries) {
      if (!name.startsWith(directory) || name.endsWith('/')) continue;
      const start = header + LOCAL_HEADER_SIZE + headers.getUint16(header + 26, true) + headers.getUint16(header + 28, true);
      const stored = bytes.subarray(start, start + size);
      yield { path: name.slice(directory.length), mode, content: method === STORED ? stored : await inflate(stored) };
    }
  }

  async read(name) {
    const entry = this.#entries.get(name);
    if (!entry) return undefined;
    const header = await view(this.#blob.slice(entry.header, entry.header + LOCAL_HEADER_SIZE));
    const start = entry.header + LOCAL_HEADER_SIZE + header.getUint16(26, true) + header.getUint16(28, true);
    const stream = this.#blob.slice(start, start + entry.size).stream();
    return entry.method === STORED ? stream : stream.pipeThrough(new DecompressionStream('deflate-raw'));
  }
}

export async function createZip(files) {
  const contents = [];
  const directory = [];
  let offset = 0;
  for (const { path, mode, content } of files) {
    const name = new TextEncoder().encode(path);
    const compressed = await new Response(new Blob([content]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    const common = [[2, VERSION], [2, UTF8], [2, DEFLATED], [4, 0], [4, checksum(content)], [4, compressed.byteLength], [4, content.length], [2, name.length], [2, 0]];
    contents.push(fields([4, LOCAL_ENTRY], ...common), name, compressed);
    directory.push(fields([4, DIRECTORY_ENTRY], [2, MADE_ON_UNIX | VERSION], ...common, [2, 0], [2, 0], [2, 0], [4, ((REGULAR_FILE | mode) << 16) >>> 0], [4, offset]), name);
    offset += LOCAL_HEADER_SIZE + name.length + compressed.byteLength;
  }
  const size = new Blob(directory).size;
  const end = fields([4, END_OF_DIRECTORY], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]);
  return new Blob([...contents, ...directory, end], { type: 'application/zip' });
}
