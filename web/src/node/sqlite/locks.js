export const [NONE, SHARED, EXCLUSIVE] = [0, 1, 4];
const RESERVED = 2;
const [WRITER, IS_PENDING, CHANGES, FIRST_READER] = [0, 1, 2, 3];
const WORDS = 64;
const MOST_DATABASES = 256;
const tooMany = () => Object.assign(new Error('EMFILE: too many open databases'), { code: 'EMFILE' });

export class Lock {
  #words;
  #seat;
  #level = NONE;

  constructor(table, { region, seat }) {
    this.#words = table.subarray(region * WORDS, (region + 1) * WORDS);
    this.#seat = seat;
  }

  get level() {
    return this.#level;
  }

  get changes() {
    return Atomics.load(this.#words, CHANGES);
  }

  get isReserved() {
    return Atomics.load(this.#words, WRITER) !== 0;
  }

  change() {
    return Atomics.add(this.#words, CHANGES, 1) + 1;
  }

  #isShared() {
    for (let i = FIRST_READER; i < WORDS; i++) if (i !== this.#seat && Atomics.load(this.#words, i)) return true;
    return false;
  }

  acquire(level) {
    if (this.#level === NONE) {
      Atomics.store(this.#words, this.#seat, 1);
      if (Atomics.load(this.#words, IS_PENDING)) {
        Atomics.store(this.#words, this.#seat, 0);
        return false;
      }
      this.#level = SHARED;
    }
    if (level >= RESERVED && this.#level < RESERVED) {
      if (Atomics.compareExchange(this.#words, WRITER, 0, this.#seat)) return false;
      this.#level = RESERVED;
    }
    if (level === EXCLUSIVE) {
      Atomics.store(this.#words, IS_PENDING, 1);
      if (this.#isShared()) return false;
    }
    this.#level = level;
    return true;
  }

  release(level = NONE) {
    if (Atomics.load(this.#words, WRITER) === this.#seat) {
      Atomics.store(this.#words, IS_PENDING, 0);
      Atomics.store(this.#words, WRITER, 0);
    }
    if (level === NONE) Atomics.store(this.#words, this.#seat, 0);
    this.#level = level;
  }
}

export class LockTable {
  #opened = new Map();

  constructor(words = new Int32Array(new SharedArrayBuffer(MOST_DATABASES * WORDS * Int32Array.BYTES_PER_ELEMENT))) {
    this.words = words;
  }

  #regionFor(path) {
    const known = this.#opened.get(path);
    if (known) return known;
    const used = new Set([...this.#opened.values()].map(({ region }) => region));
    let region = 0;
    while (used.has(region)) region++;
    if (region * WORDS >= this.words.length) throw tooMany();
    const opened = { region, seats: new Set() };
    this.#opened.set(path, opened);
    return opened;
  }

  open(path) {
    const { region, seats } = this.#regionFor(path);
    let seat = FIRST_READER;
    while (seats.has(seat)) seat++;
    if (seat >= WORDS) throw tooMany();
    seats.add(seat);
    return { region, seat };
  }

  close(path, seat) {
    const opened = this.#opened.get(path);
    if (!opened?.seats.delete(seat)) return;
    new Lock(this.words, { region: opened.region, seat }).release();
    if (!opened.seats.size) this.#opened.delete(path);
  }
}

export const lockTableOfOne = () => new LockTable(new Int32Array(WORDS));
