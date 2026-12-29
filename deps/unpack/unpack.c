#include <lzma.h>
#include <stdlib.h>
#include <zstd.h>

#define EXPORT(name) __attribute__((export_name(#name)))
#define BUFFER (1 << 18)

__attribute__((import_module("page"), import_name("emit"))) void emit(const unsigned char *data, size_t size);

struct unpacker {
  ZSTD_DStream *zstd;
  lzma_stream xz;
};

static unsigned char input[BUFFER], output[BUFFER];

EXPORT(input) unsigned char *get_input(void) { return input; }
EXPORT(capacity) size_t get_capacity(void) { return BUFFER; }

EXPORT(open_zstd) struct unpacker *open_zstd(void) {
  struct unpacker *unpacker = calloc(1, sizeof *unpacker);
  unpacker->zstd = ZSTD_createDStream();
  return unpacker;
}

EXPORT(open_xz) struct unpacker *open_xz(void) {
  struct unpacker *unpacker = calloc(1, sizeof *unpacker);
  if (lzma_stream_decoder(&unpacker->xz, UINT64_MAX, LZMA_CONCATENATED) == LZMA_OK) return unpacker;
  free(unpacker);
  return NULL;
}

static int push_zstd(struct unpacker *unpacker, size_t size) {
  ZSTD_inBuffer in = { input, size, 0 };
  size_t left;
  ZSTD_outBuffer out;
  do {
    out = (ZSTD_outBuffer){ output, BUFFER, 0 };
    left = ZSTD_decompressStream(unpacker->zstd, &out, &in);
    if (ZSTD_isError(left)) return -1;
    if (out.pos) emit(output, out.pos);
  } while (in.pos < in.size || out.pos == out.size);
  return left == 0;
}

static int push_xz(struct unpacker *unpacker, size_t size) {
  lzma_stream *xz = &unpacker->xz;
  lzma_ret result;
  xz->next_in = input;
  xz->avail_in = size;
  do {
    xz->next_out = output;
    xz->avail_out = BUFFER;
    result = lzma_code(xz, size ? LZMA_RUN : LZMA_FINISH);
    if (xz->avail_out < BUFFER) emit(output, BUFFER - xz->avail_out);
  } while (result == LZMA_OK && (xz->avail_in || !xz->avail_out));
  return result == LZMA_STREAM_END ? 1 : result == LZMA_OK || (result == LZMA_BUF_ERROR && size) ? 0 : -1;
}

EXPORT(push) int push(struct unpacker *unpacker, size_t size) {
  return unpacker->zstd ? push_zstd(unpacker, size) : push_xz(unpacker, size);
}

EXPORT(close) void close_unpacker(struct unpacker *unpacker) {
  if (unpacker->zstd) ZSTD_freeDStream(unpacker->zstd);
  else lzma_end(&unpacker->xz);
  free(unpacker);
}
