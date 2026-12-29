import zlib from '@jspm/core/nodelibs/zlib';
import { codec, freeing } from './codec.js';

const { Z_NO_FLUSH, Z_OK, Z_STREAM_END, Z_NEED_DICT, Z_DATA_ERROR, Z_STREAM_ERROR } = zlib;
const [DEFLATE, INFLATE, GZIP, GUNZIP, DEFLATERAW, INFLATERAW, UNZIP] = [1, 2, 3, 4, 5, 6, 7];
const NONE = 0;
const DEFLATING = new Set([DEFLATE, GZIP, DEFLATERAW]);
const EXTRA_WINDOW_BITS = { [GZIP]: 16, [GUNZIP]: 16, [UNZIP]: 32 };
const GZIP_MAGIC = [0x1f, 0x8b];
const streams = freeing('stream_close');

function run({ handle, strm }, flush) {
  const { capacity, give, taken, stream_run: advance, stream_unread: unread, stream_free: free, stream_message: message, text } = codec();
  for (;;) {
    const [given, room] = [Math.min(strm.avail_in, capacity), Math.min(strm.avail_out, capacity)];
    const isLast = given === strm.avail_in;
    give(strm.input.subarray(strm.next_in, strm.next_in + given));
    const code = advance(handle, given, room, isLast ? flush : Z_NO_FLUSH);
    const [read, written] = [given - unread(handle), room - free(handle)];
    strm.output.set(taken(written), strm.next_out);
    strm.next_in += read;
    strm.avail_in -= read;
    strm.next_out += written;
    strm.avail_out -= written;
    strm.msg = message(handle) && text(message(handle));
    if (code !== Z_OK || !strm.avail_out || (isLast && written < room)) return code;
  }
}

const native = {
  _init(level, windowBits, memLevel, strategy, dictionary) {
    const bits = this.mode === DEFLATERAW || this.mode === INFLATERAW ? -windowBits : windowBits + (EXTRA_WINDOW_BITS[this.mode] ?? 0);
    Object.assign(this, { level, windowBits: bits, memLevel, strategy, flush: Z_NO_FLUSH, err: Z_OK, strm: { msg: '' }, dictionary, write_in_progress: false, init_done: true });
    this.handle = codec().stream_open(DEFLATING.has(this.mode), level, bits, memLevel, strategy);
    if (this.handle) streams.own(this, this.handle);
    else {
      this.err = Z_STREAM_ERROR;
      this._error('Init error');
    }
  },

  _setDictionary() {
    if (!this.dictionary || !(DEFLATING.has(this.mode) || this.mode === INFLATERAW)) return;
    this.err = this._giveDictionary();
    if (this.err !== Z_OK) this._error('Failed to set dictionary');
  },

  _giveDictionary() {
    codec().give(this.dictionary);
    return codec().stream_set_dictionary(this.handle, this.dictionary.length);
  },

  _recognize({ input, next_in: start, avail_in: size }) {
    for (let at = start; at < start + size && this.mode === UNZIP; at++) {
      if (input[at] !== GZIP_MAGIC[this.gzip_id_bytes_read]) this.mode = INFLATE;
      else if (++this.gzip_id_bytes_read === GZIP_MAGIC.length) this.mode = GUNZIP;
    }
  },

  _process() {
    if (this.mode === UNZIP) this._recognize(this.strm);
    this.err = run(this, this.flush);
    if (DEFLATING.has(this.mode)) return;
    if (this.err === Z_NEED_DICT && this.dictionary) {
      const code = this._giveDictionary();
      if (code === Z_OK) this.err = run(this, this.flush);
      else if (code !== Z_DATA_ERROR) this.err = code;
    }
    while (this.err === Z_STREAM_END && this.mode === GUNZIP && this.strm.avail_in && this.strm.input[this.strm.next_in]) {
      this.reset();
      this.err = run(this, this.flush);
    }
  },

  _reset() {
    this.err = codec().stream_reset(this.handle);
    if (this.err !== Z_OK) this._error('Failed to reset stream');
  },

  params(level, strategy) {
    this.err = codec().stream_set_parameters(this.handle, level, strategy);
    if (this.err !== Z_OK) this._error('Failed to set parameters');
  },

  close() {
    this.pending_close = this.write_in_progress;
    if (this.pending_close || this.mode === NONE) return;
    streams.disown(this);
    if (this.handle) codec().stream_close(this.handle);
    Object.assign(this, { mode: NONE, handle: 0, dictionary: null });
  },
};

Object.assign(Object.getPrototypeOf(new zlib.Inflate()._handle), native);

export default zlib;
