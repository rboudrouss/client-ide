const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const END_SIZE = 22;
const MAX_COMMENT = 65_535;
const LOCAL_HEADER_SIZE = 30;
const STORED = 0;

const view = async (blob) => new DataView(await blob.arrayBuffer());

export class ZipArchive {
  #blob;
  #entries;

  constructor(blob, entries) {
    this.#blob = blob;
    this.#entries = entries;
  }

  static async open(blob) {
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
        header: directory.getUint32(offset + 42, true),
      });
      offset += 46 + nameSize + extraSize + commentSize;
    }
    return new ZipArchive(blob, entries);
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
