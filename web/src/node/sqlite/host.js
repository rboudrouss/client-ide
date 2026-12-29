import { LockTable } from './locks.js';

const HEADER = 100;
const [WRITABLE, READ_VERSION, WRITE_AHEAD_LOG] = [2, 19, 2];
const [CANTOPEN, CANTOPEN_ISDIR] = [14, 526];
const locks = new LockTable();
export const databaseLocks = locks.words;

export class DatabaseHost {
  #files;
  #held = [];

  constructor(files) {
    this.#files = files;
  }

  dispose() {
    for (const { path, seat } of this.#held.splice(0)) locks.close(path, seat);
  }

  #status(path) {
    return this.#files.stat(path).catch(() => undefined);
  }

  #header(path, parts) {
    const [offset, data] = parts?.[0] ?? [];
    return offset === 0 && data.length >= HEADER ? data.subarray(0, HEADER) : this.#files.read(path, 0, HEADER);
  }

  async #look(path, parts) {
    const [{ size, mtimeMs }, header] = await Promise.all([this.#files.stat(path), this.#header(path, parts)]);
    return { size, header, version: `${size} ${mtimeMs} ${header.toHex()}` };
  }

  async open(path, isCreated) {
    const status = await this.#status(path);
    if (status?.type === 'dir') return { status: CANTOPEN_ISDIR };
    if (!status && !isCreated) return { status: CANTOPEN };
    if (!status) await this.#files.write(path, new Uint8Array(), { create: true, truncate: false });
    const [{ header, ...seen }, isWritable] = await Promise.all([this.#seen(path), this.#files.access(path, WRITABLE).then(() => true, () => false)]);
    const hasLog = header[READ_VERSION] === WRITE_AHEAD_LOG && Boolean((await this.#status(`${path}-wal`))?.size);
    const place = locks.open(path);
    this.#held.push({ path, seat: place.seat });
    return { ...seen, ...place, isWritable, hasLog };
  }

  async #seen(path) {
    const [seen, journal] = await Promise.all([this.#look(path), this.#status(`${path}-journal`)]);
    return { ...seen, journalAge: journal?.size ? Date.now() - journal.mtimeMs : undefined };
  }

  async snapshot(path) {
    const { size, version, journalAge } = await this.#seen(path);
    return { size, version, journalAge };
  }

  async close(path, seat) {
    this.#held = this.#held.filter((held) => held.path !== path || held.seat !== seat);
    locks.close(path, seat);
  }

  async commit(path, size, isShorter, parts) {
    if (isShorter) await this.#files.truncate(path, size);
    await Promise.all(parts.map(([offset, data]) => this.#files.write(path, data, { create: false, truncate: false, offset })));
    const { size: kept, version } = await this.#look(path, parts);
    return { size: kept, version };
  }
}
