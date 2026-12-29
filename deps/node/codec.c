#include <mbedtls/md.h>
#include <mbedtls/pkcs5.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>

#define EXPORT(name) __attribute__((export_name(#name)))
#define BUFFER (1 << 18)

static unsigned char input[BUFFER], output[BUFFER];

EXPORT(input) unsigned char *get_input(void) { return input; }
EXPORT(output) unsigned char *get_output(void) { return output; }
EXPORT(capacity) size_t get_capacity(void) { return BUFFER; }
EXPORT(allocate) void *allocate(size_t size) { return malloc(size); }
EXPORT(release) void release(void *memory) { free(memory); }

EXPORT(hash_open) mbedtls_md_context_t *hash_open(int type) {
  mbedtls_md_context_t *hash = calloc(1, sizeof *hash);
  if (!hash) return NULL;
  if (!mbedtls_md_setup(hash, mbedtls_md_info_from_type(type), 0) && !mbedtls_md_starts(hash)) return hash;
  mbedtls_md_free(hash);
  free(hash);
  return NULL;
}

EXPORT(hash_copy) mbedtls_md_context_t *hash_copy(int type, const mbedtls_md_context_t *from) {
  mbedtls_md_context_t *hash = hash_open(type);
  if (hash) mbedtls_md_clone(hash, from);
  return hash;
}

EXPORT(hash_update) void hash_update(mbedtls_md_context_t *hash, size_t size) { mbedtls_md_update(hash, input, size); }

EXPORT(hash_close) void hash_close(mbedtls_md_context_t *hash) {
  mbedtls_md_free(hash);
  free(hash);
}

EXPORT(hash_digest) size_t hash_digest(mbedtls_md_context_t *hash) {
  size_t size = mbedtls_md_get_size(mbedtls_md_info_from_ctx(hash));
  mbedtls_md_finish(hash, output);
  hash_close(hash);
  return size;
}

EXPORT(pbkdf2) int pbkdf2(int type, const unsigned char *password, size_t password_size, const unsigned char *salt, size_t salt_size, unsigned iterations, unsigned char *key, size_t key_size) {
  return mbedtls_pkcs5_pbkdf2_hmac_ext(type, password, password_size, salt, salt_size, iterations, key_size, key);
}

static void salsa(uint32_t block[16]) {
  uint32_t x[16];
  memcpy(x, block, sizeof x);
#define MIX(to, a, b, bits) x[to] ^= __builtin_rotateleft32(x[a] + x[b], bits)
#define QUARTER(a, b, c, d) MIX(b, a, d, 7); MIX(c, b, a, 9); MIX(d, c, b, 13); MIX(a, d, c, 18)
  for (int round = 0; round < 4; round++) {
    QUARTER(0, 4, 8, 12); QUARTER(5, 9, 13, 1); QUARTER(10, 14, 2, 6); QUARTER(15, 3, 7, 11);
    QUARTER(0, 1, 2, 3); QUARTER(5, 6, 7, 4); QUARTER(10, 11, 8, 9); QUARTER(15, 12, 13, 14);
  }
  for (int i = 0; i < 16; i++) block[i] += x[i];
}

static void mix_blocks(uint32_t *blocks, uint32_t *mixed, unsigned r) {
  uint32_t x[16];
  memcpy(x, blocks + (2 * r - 1) * 16, sizeof x);
  for (unsigned i = 0; i < 2 * r; i++) {
    for (int j = 0; j < 16; j++) x[j] ^= blocks[i * 16 + j];
    salsa(x);
    memcpy(mixed + (i / 2 + (i & 1) * r) * 16, x, sizeof x);
  }
  memcpy(blocks, mixed, 128 * r);
}

EXPORT(scrypt) int scrypt(const unsigned char *password, size_t password_size, const unsigned char *salt, size_t salt_size, unsigned n, unsigned r, unsigned p, unsigned char *key, size_t key_size) {
  size_t size = 128 * (size_t) r, words = 32 * (size_t) r;
  uint32_t *blocks = malloc(size * p), *history = malloc(size * n), *mixed = malloc(size);
  int code = -1;
  if (blocks && history && mixed) {
    code = pbkdf2(MBEDTLS_MD_SHA256, password, password_size, salt, salt_size, 1, (unsigned char *) blocks, size * p);
    for (uint32_t *block = blocks; block < blocks + words * p; block += words) {
      for (unsigned i = 0; i < n; i++) {
        memcpy(history + i * words, block, size);
        mix_blocks(block, mixed, r);
      }
      for (unsigned i = 0; i < n; i++) {
        const uint32_t *earlier = history + (block[words - 16] & (n - 1)) * words;
        for (size_t j = 0; j < words; j++) block[j] ^= earlier[j];
        mix_blocks(block, mixed, r);
      }
    }
    if (!code) code = pbkdf2(MBEDTLS_MD_SHA256, password, password_size, (unsigned char *) blocks, size * p, 1, key, key_size);
  }
  free(mixed);
  free(history);
  free(blocks);
  return code;
}

struct stream {
  z_stream z;
  int deflates;
};

EXPORT(stream_open) struct stream *stream_open(int deflates, int level, int window_bits, int memory_level, int strategy) {
  struct stream *stream = calloc(1, sizeof *stream);
  if (!stream) return NULL;
  stream->deflates = deflates;
  int code = deflates ? deflateInit2(&stream->z, level, Z_DEFLATED, window_bits, memory_level, strategy) : inflateInit2(&stream->z, window_bits);
  if (code == Z_OK) return stream;
  free(stream);
  return NULL;
}

EXPORT(stream_run) int stream_run(struct stream *stream, size_t input_size, size_t output_size, int flush) {
  stream->z.next_in = input;
  stream->z.avail_in = input_size;
  stream->z.next_out = output;
  stream->z.avail_out = output_size;
  return stream->deflates ? deflate(&stream->z, flush) : inflate(&stream->z, flush);
}

EXPORT(stream_unread) size_t stream_unread(const struct stream *stream) { return stream->z.avail_in; }
EXPORT(stream_free) size_t stream_free(const struct stream *stream) { return stream->z.avail_out; }
EXPORT(stream_message) const char *stream_message(const struct stream *stream) { return stream->z.msg; }

EXPORT(stream_set_dictionary) int stream_set_dictionary(struct stream *stream, size_t size) {
  return stream->deflates ? deflateSetDictionary(&stream->z, input, size) : inflateSetDictionary(&stream->z, input, size);
}

EXPORT(stream_set_parameters) int stream_set_parameters(struct stream *stream, int level, int strategy) {
  stream->z.avail_in = 0;
  stream->z.next_out = output;
  stream->z.avail_out = BUFFER;
  return deflateParams(&stream->z, level, strategy);
}

EXPORT(stream_reset) int stream_reset(struct stream *stream) { return stream->deflates ? deflateReset(&stream->z) : inflateReset(&stream->z); }

EXPORT(stream_close) void stream_close(struct stream *stream) {
  if (stream->deflates) deflateEnd(&stream->z);
  else inflateEnd(&stream->z);
  free(stream);
}
