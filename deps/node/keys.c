#include <mbedtls/aes.h>
#include <mbedtls/bignum.h>
#include <mbedtls/cipher.h>
#include <mbedtls/ecdsa.h>
#include <mbedtls/ecp.h>
#include <mbedtls/rsa.h>
#include <monocypher.h>
#include <monocypher-ed25519.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define EXPORT(name) __attribute__((export_name(#name)))
#define BUFFER (1 << 18)
#define TRY(call) if ((status = (call))) goto done
#define NUMBERS(...) mbedtls_mpi *const all[] = { __VA_ARGS__ }; for (size_t i = 0; i < sizeof all / sizeof *all; i++) mbedtls_mpi_init(all[i])
#define FREE_NUMBERS() for (size_t i = 0; i < sizeof all / sizeof *all; i++) mbedtls_mpi_free(all[i])

struct bytes {
  const unsigned char *start;
  size_t size;
};

__attribute__((import_module("client-ide"), import_name("random"))) void fill_randomly(unsigned char *to, size_t size);

static int draw(void *unused, unsigned char *to, size_t size) {
  (void)unused;
  fill_randomly(to, size);
  return 0;
}

static unsigned char input[BUFFER], output[BUFFER + 64];

EXPORT(input) unsigned char *get_input(void) { return input; }
EXPORT(output) unsigned char *get_output(void) { return output; }
EXPORT(capacity) size_t get_capacity(void) { return BUFFER; }
EXPORT(allocate) void *allocate(size_t size) { return malloc(size); }
EXPORT(release) void release(void *memory) { free(memory); }

static int read_number(mbedtls_mpi *number, struct bytes from) { return mbedtls_mpi_read_binary(number, from.start, from.size); }

EXPORT(power) int power(const struct bytes given[3], unsigned char *result) {
  int status;
  mbedtls_mpi base, exponent, modulus;
  NUMBERS(&base, &exponent, &modulus);
  TRY(read_number(&base, given[0]));
  TRY(read_number(&exponent, given[1]));
  TRY(read_number(&modulus, given[2]));
  TRY(mbedtls_mpi_mod_mpi(&base, &base, &modulus));
  TRY(mbedtls_mpi_exp_mod(&base, &base, &exponent, &modulus, NULL));
  status = mbedtls_mpi_write_binary(&base, result, given[2].size);
done:
  FREE_NUMBERS();
  return status;
}

EXPORT(private_power) int private_power(const struct bytes given[6], unsigned char *result, size_t size) {
  int status;
  mbedtls_mpi base, p, q, dp, dq, qi, first, second;
  NUMBERS(&base, &p, &q, &dp, &dq, &qi, &first, &second);
  for (int i = 0; i < 6; i++) TRY(read_number(all[i], given[i]));
  TRY(mbedtls_mpi_mod_mpi(&first, &base, &p));
  TRY(mbedtls_mpi_exp_mod(&first, &first, &dp, &p, NULL));
  TRY(mbedtls_mpi_mod_mpi(&second, &base, &q));
  TRY(mbedtls_mpi_exp_mod(&second, &second, &dq, &q, NULL));
  TRY(mbedtls_mpi_sub_mpi(&first, &first, &second));
  TRY(mbedtls_mpi_mul_mpi(&first, &first, &qi));
  TRY(mbedtls_mpi_mod_mpi(&first, &first, &p));
  TRY(mbedtls_mpi_mul_mpi(&first, &first, &q));
  TRY(mbedtls_mpi_add_mpi(&first, &first, &second));
  status = mbedtls_mpi_write_binary(&first, result, size);
done:
  FREE_NUMBERS();
  return status;
}

EXPORT(rsa_generate) int rsa_generate(unsigned bits, int exponent, unsigned char *parts) {
  int status;
  size_t size = (bits + 7) / 8;
  mbedtls_rsa_context rsa;
  mbedtls_mpi n, p, q, d, dp, dq, qi;
  NUMBERS(&n, &p, &q, &d, &dp, &dq, &qi);
  mbedtls_rsa_init(&rsa);
  TRY(mbedtls_rsa_gen_key(&rsa, draw, NULL, bits, exponent));
  TRY(mbedtls_rsa_export(&rsa, &n, &p, &q, &d, NULL));
  TRY(mbedtls_rsa_export_crt(&rsa, &dp, &dq, &qi));
  for (int i = 0; i < 7; i++) TRY(mbedtls_mpi_write_binary(all[i], parts + i * size, size));
done:
  mbedtls_rsa_free(&rsa);
  FREE_NUMBERS();
  return status;
}

EXPORT(prime_generate) int prime_generate(unsigned bits, int is_safe, unsigned char *prime) {
  mbedtls_mpi number;
  mbedtls_mpi_init(&number);
  int status = mbedtls_mpi_gen_prime(&number, bits, is_safe ? MBEDTLS_MPI_GEN_PRIME_FLAG_DH : 0, draw, NULL);
  if (!status) status = mbedtls_mpi_write_binary(&number, prime, (bits + 7) / 8);
  mbedtls_mpi_free(&number);
  return status;
}

EXPORT(prime_check) int prime_check(const struct bytes *given, int rounds) {
  mbedtls_mpi number;
  mbedtls_mpi_init(&number);
  int status = read_number(&number, *given);
  if (!status) status = mbedtls_mpi_is_prime_ext(&number, rounds, draw, NULL);
  mbedtls_mpi_free(&number);
  return status;
}

EXPORT(ec_generate) int ec_generate(int curve, unsigned char *secret, size_t size) {
  int status;
  mbedtls_ecp_group group;
  mbedtls_mpi scalar;
  mbedtls_ecp_group_init(&group);
  mbedtls_mpi_init(&scalar);
  TRY(mbedtls_ecp_group_load(&group, curve));
  TRY(mbedtls_ecp_gen_privkey(&group, &scalar, draw, NULL));
  status = mbedtls_mpi_write_binary(&scalar, secret, size);
done:
  mbedtls_mpi_free(&scalar);
  mbedtls_ecp_group_free(&group);
  return status;
}

EXPORT(ec_point) int ec_point(int curve, const struct bytes given[2], int is_compressed, unsigned char *result, size_t capacity) {
  int status;
  size_t size = 0;
  mbedtls_ecp_group group;
  mbedtls_ecp_point point;
  mbedtls_mpi scalar;
  mbedtls_ecp_group_init(&group);
  mbedtls_ecp_point_init(&point);
  mbedtls_mpi_init(&scalar);
  TRY(mbedtls_ecp_group_load(&group, curve));
  if (given[1].start) {
    TRY(mbedtls_ecp_point_read_binary(&group, &point, given[1].start, given[1].size));
    TRY(mbedtls_ecp_check_pubkey(&group, &point));
  } else TRY(mbedtls_ecp_copy(&point, &group.G));
  if (given[0].start) {
    TRY(read_number(&scalar, given[0]));
    TRY(mbedtls_ecp_mul(&group, &point, &scalar, &point, draw, NULL));
  }
  status = mbedtls_ecp_point_write_binary(&group, &point, is_compressed ? MBEDTLS_ECP_PF_COMPRESSED : MBEDTLS_ECP_PF_UNCOMPRESSED, &size, result, capacity);
done:
  mbedtls_mpi_free(&scalar);
  mbedtls_ecp_point_free(&point);
  mbedtls_ecp_group_free(&group);
  return status ? status : (int)size;
}

EXPORT(ec_sign) int ec_sign(int curve, const struct bytes given[2], unsigned char *signature, size_t half) {
  int status;
  mbedtls_ecp_group group;
  mbedtls_mpi secret, r, s;
  NUMBERS(&secret, &r, &s);
  mbedtls_ecp_group_init(&group);
  TRY(mbedtls_ecp_group_load(&group, curve));
  TRY(read_number(&secret, given[0]));
  TRY(mbedtls_ecdsa_sign(&group, &r, &s, &secret, given[1].start, given[1].size, draw, NULL));
  TRY(mbedtls_mpi_write_binary(&r, signature, half));
  status = mbedtls_mpi_write_binary(&s, signature + half, half);
done:
  mbedtls_ecp_group_free(&group);
  FREE_NUMBERS();
  return status;
}

EXPORT(ec_verify) int ec_verify(int curve, const struct bytes given[4]) {
  int status;
  mbedtls_ecp_group group;
  mbedtls_ecp_point point;
  mbedtls_mpi r, s;
  NUMBERS(&r, &s);
  mbedtls_ecp_group_init(&group);
  mbedtls_ecp_point_init(&point);
  TRY(mbedtls_ecp_group_load(&group, curve));
  TRY(mbedtls_ecp_point_read_binary(&group, &point, given[0].start, given[0].size));
  TRY(read_number(&r, given[2]));
  TRY(read_number(&s, given[3]));
  status = mbedtls_ecdsa_verify(&group, given[1].start, given[1].size, &point, &r, &s);
done:
  mbedtls_ecp_point_free(&point);
  mbedtls_ecp_group_free(&group);
  FREE_NUMBERS();
  return status;
}

EXPORT(ed25519_public) void ed25519_public(unsigned char seed[32], unsigned char public[32]) {
  unsigned char secret[64];
  crypto_ed25519_key_pair(secret, public, seed);
}

EXPORT(ed25519_sign) void ed25519_sign(unsigned char seed[32], const unsigned char *message, size_t size, unsigned char signature[64]) {
  unsigned char secret[64], public[32];
  crypto_ed25519_key_pair(secret, public, seed);
  crypto_ed25519_sign(signature, secret, message, size);
}

EXPORT(ed25519_verify) int ed25519_verify(const unsigned char public[32], const unsigned char *message, size_t size, const unsigned char signature[64]) {
  return crypto_ed25519_check(signature, public, message, size);
}

EXPORT(x25519_public) void x25519_public(const unsigned char secret[32], unsigned char public[32]) { crypto_x25519_public_key(public, secret); }

EXPORT(x25519) void x25519(const unsigned char secret[32], const unsigned char public[32], unsigned char shared[32]) { crypto_x25519(shared, secret, public); }

EXPORT(argon2) int argon2(int algorithm, const struct bytes given[4], unsigned lanes, unsigned blocks, unsigned passes, unsigned char *result, size_t size) {
  void *memory = malloc((size_t)blocks * 1024);
  if (!memory) return -1;
  crypto_argon2(result, size, memory, (crypto_argon2_config){ algorithm, blocks, passes, lanes },
                (crypto_argon2_inputs){ given[0].start, given[1].start, given[0].size, given[1].size },
                (crypto_argon2_extras){ given[2].start, given[3].start, given[2].size, given[3].size });
  free(memory);
  return 0;
}

struct cipher {
  mbedtls_cipher_context_t context;
  mbedtls_aes_context aes;
  unsigned char register_[16];
  int is_by_bytes, encrypts;
};

EXPORT(cipher_open) struct cipher *cipher_open(const char *name, const struct bytes given[2], int encrypts, int is_by_bytes) {
  struct cipher *cipher = calloc(1, sizeof *cipher);
  if (!cipher) return NULL;
  const struct bytes key = given[0], vector = given[1];
  const mbedtls_cipher_info_t *info = mbedtls_cipher_info_from_string(name);
  mbedtls_cipher_init(&cipher->context);
  mbedtls_aes_init(&cipher->aes);
  cipher->encrypts = encrypts;
  cipher->is_by_bytes = is_by_bytes;
  int status = info ? 0 : -1;
  if (is_by_bytes) {
    memcpy(cipher->register_, vector.start, sizeof cipher->register_);
    if (!mbedtls_aes_setkey_enc(&cipher->aes, key.start, key.size * 8)) return cipher;
    status = -1;
  }
  if (!status) status = mbedtls_cipher_setup(&cipher->context, info);
  if (!status) status = mbedtls_cipher_setkey(&cipher->context, key.start, key.size * 8, encrypts ? MBEDTLS_ENCRYPT : MBEDTLS_DECRYPT);
  if (!status && mbedtls_cipher_info_get_mode(info) == MBEDTLS_MODE_CBC) status = mbedtls_cipher_set_padding_mode(&cipher->context, MBEDTLS_PADDING_NONE);
  if (!status && vector.size) status = mbedtls_cipher_set_iv(&cipher->context, vector.start, vector.size);
  if (!status) status = mbedtls_cipher_reset(&cipher->context);
  if (!status) return cipher;
  mbedtls_cipher_free(&cipher->context);
  free(cipher);
  return NULL;
}

EXPORT(cipher_authenticate) int cipher_authenticate(struct cipher *cipher, const unsigned char *data, size_t size) {
  return mbedtls_cipher_update_ad(&cipher->context, data, size);
}

EXPORT(cipher_update) int cipher_update(struct cipher *cipher, size_t size) {
  size_t written = 0;
  if (cipher->is_by_bytes) return mbedtls_aes_crypt_cfb8(&cipher->aes, cipher->encrypts ? MBEDTLS_AES_ENCRYPT : MBEDTLS_AES_DECRYPT, size, cipher->register_, input, output);
  if (mbedtls_cipher_get_cipher_mode(&cipher->context) != MBEDTLS_MODE_ECB) return mbedtls_cipher_update(&cipher->context, input, size, output, &written);
  size_t block = mbedtls_cipher_get_block_size(&cipher->context);
  int status = 0;
  for (size_t at = 0; !status && at + block <= size; at += block) status = mbedtls_cipher_update(&cipher->context, input + at, block, output + at, &written);
  return status;
}

EXPORT(cipher_tag) int cipher_tag(struct cipher *cipher) {
  size_t written = 0;
  int status = mbedtls_cipher_finish(&cipher->context, output, &written);
  return status ? status : mbedtls_cipher_write_tag(&cipher->context, output, 16);
}

EXPORT(cipher_check) int cipher_check(struct cipher *cipher, size_t size) {
  size_t written = 0;
  int status = mbedtls_cipher_finish(&cipher->context, output, &written);
  return status ? status : mbedtls_cipher_check_tag(&cipher->context, input, size);
}

EXPORT(cipher_close) void cipher_close(struct cipher *cipher) {
  mbedtls_cipher_free(&cipher->context);
  mbedtls_aes_free(&cipher->aes);
  free(cipher);
}
