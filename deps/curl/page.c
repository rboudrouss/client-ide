#include "curl_setup.h"

#include <sys/random.h>

#include "cfilters.h"
#include "urldata.h"
#include "vtls/vtls.h"
#include "vtls/vtls_int.h"

/* The page does the TLS of what leaves for port 443: it takes the plain text too. */

static size_t page_version(char *buffer, size_t size) {
  return curl_msnprintf(buffer, size, "browser");
}

static CURLcode page_shutdown(struct Curl_cfilter *cf, struct Curl_easy *data, bool send_shutdown, bool *done) {
  (void)cf, (void)data, (void)send_shutdown;
  *done = TRUE;
  return CURLE_OK;
}

static bool page_data_pending(struct Curl_cfilter *cf, const struct Curl_easy *data) {
  (void)cf, (void)data;
  return FALSE;
}

static CURLcode page_random(struct Curl_easy *data, unsigned char *entropy, size_t length) {
  (void)data;
  return length <= 256 && !getentropy(entropy, length) ? CURLE_OK : CURLE_FAILED_INIT;
}

static CURLcode page_connect(struct Curl_cfilter *cf, struct Curl_easy *data, bool *done) {
  struct ssl_connect_data *connection = cf->ctx;
  (void)data;
  connection->state = ssl_connection_complete;
  *done = TRUE;
  return CURLE_OK;
}

static void *page_internals(struct ssl_connect_data *connection, CURLINFO info) {
  (void)info;
  return connection->backend;
}

static void page_close(struct Curl_cfilter *cf, struct Curl_easy *data) {
  (void)cf, (void)data;
}

static CURLcode page_recv(struct Curl_cfilter *cf, struct Curl_easy *data, char *buffer, size_t length, size_t *received) {
  return Curl_conn_cf_recv(cf->next, data, buffer, length, received);
}

static CURLcode page_send(struct Curl_cfilter *cf, struct Curl_easy *data, const void *bytes, size_t length, size_t *sent) {
  return Curl_conn_cf_send(cf->next, data, bytes, length, FALSE, sent);
}

const struct Curl_ssl Curl_ssl_rustls = {
  .info = { CURLSSLBACKEND_RUSTLS, "browser" },
  .supports = SSLSUPP_CAINFO_BLOB | SSLSUPP_CIPHER_LIST | SSLSUPP_TLS13_CIPHERSUITES | SSLSUPP_CRLFILE,
  .sizeof_ssl_backend_data = 1,
  .version = page_version,
  .shut_down = page_shutdown,
  .data_pending = page_data_pending,
  .random = page_random,
  .do_connect = page_connect,
  .adjust_pollset = Curl_ssl_adjust_pollset,
  .get_internals = page_internals,
  .close = page_close,
  .recv_plain = page_recv,
  .send_plain = page_send,
};
