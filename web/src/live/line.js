import { concatenate } from '../network/bytes.js';

const ALGORITHM = 'AES-GCM';
const VECTOR = 12;
const PIECE = 2 ** 18;
const [MORE, LAST] = [0, 1];

export const importKey = (bytes) => crypto.subtle.importKey('raw', bytes, ALGORITHM, false, ['encrypt', 'decrypt']);

export class Line {
  #key;
  #transmit;
  #sending = Promise.resolve();
  #receiving = Promise.resolve();
  #pieces = [];

  constructor(key, transmit, deliver) {
    this.#key = key;
    this.#transmit = transmit;
    this.deliver = deliver;
  }

  send(bytes) {
    for (let offset = 0; offset < bytes.length; offset += PIECE) {
      const isLast = offset + PIECE >= bytes.length;
      const piece = concatenate([isLast ? LAST : MORE], bytes.subarray(offset, offset + PIECE));
      this.#sending = this.#sending.then(async () => {
        const iv = crypto.getRandomValues(new Uint8Array(VECTOR));
        this.#transmit(concatenate(iv, new Uint8Array(await crypto.subtle.encrypt({ name: ALGORITHM, iv }, this.#key, piece))));
      });
    }
  }

  receive(bytes) {
    this.#receiving = this.#receiving.then(async () => {
      const piece = new Uint8Array(await crypto.subtle.decrypt({ name: ALGORITHM, iv: bytes.subarray(0, VECTOR) }, this.#key, bytes.subarray(VECTOR)));
      this.#pieces.push(piece.subarray(1));
      if (piece[0] === LAST) this.deliver(concatenate(...this.#pieces.splice(0)));
    }).catch((error) => console.warn(`A message of the session was ignored: ${error.message}`));
  }
}
