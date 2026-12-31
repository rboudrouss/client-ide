#include <stdlib.h>
#include <string.h>
#include "changes.h"
#include "linux.h"

enum { KW_CHANGES = 0x7000, KW_CHANGES_SENT, KW_ANSWER, CAPACITY = 128 << 10 };

static size_t padded(size_t size) {
  return (size + 3) & ~(size_t)3;
}

static size_t size_of(const struct change *change) {
  return sizeof *change + padded(change->name_size) + padded(change->data_size);
}

static const char *name_of(const struct change *change) {
  return (const char *)(change + 1);
}

static struct change *change_at(struct changes *changes, size_t at) {
  return (struct change *)(changes->sent + at);
}

static void *append(struct changes *changes, struct change change, const char *name) {
  struct change *kept = (struct change *)(changes->bytes + changes->used);
  *kept = change;
  uint8_t *bytes = (uint8_t *)(kept + 1);
  memset(bytes, 0, padded(change.name_size));
  memcpy(bytes, name, change.name_size - 1);
  changes->used += size_of(kept);
  return bytes + padded(change.name_size);
}

static size_t after(struct changes *changes, size_t at, int64_t made) {
  while (made-- > 0) at += size_of(change_at(changes, at));
  return at;
}

static int failure_of(struct changes *changes, int64_t made) {
  return made < 0 ? error_number(made) : changes->failure ? error_number(-changes->failure) : 0;
}

static int64_t call(struct changes *changes, uint32_t number, int directory, size_t from, size_t to) {
  size_t size = to - from;
  changes->failure = 0;
  return ul_call(number, ul_imm(directory), ul_in(changes->sent + from, size), ul_imm(size), ul_out(&changes->failure, sizeof changes->failure));
}

static size_t make(struct changes *changes, int directory, size_t from, size_t to, int *error) {
  int64_t made = call(changes, KW_CHANGES, directory, from, to);
  *error = failure_of(changes, made);
  return after(changes, from, made);
}

static size_t end_of_directory(struct changes *changes, size_t at) {
  while (at < changes->sent_size && change_at(changes, at)->kind != CHANGE_DIRECTORY) at += size_of(change_at(changes, at));
  return at;
}

static size_t report(struct changes *changes, size_t directory, size_t at, int error) {
  const struct change *change = change_at(changes, at);
  if (change->kind != CHANGE_DIRECTORY) changes->failed(changes->context, change, name_of(change_at(changes, directory)), name_of(change), error);
  return at + size_of(change);
}

static void make_in(struct changes *changes, size_t directory, size_t at, size_t end) {
  if (at == end) return;
  const struct change *opened = change_at(changes, directory);
  int fd = changes->open_directory(changes->context, name_of(opened), opened->name_size - 1), error = errno;
  while (at < end) {
    if (fd >= 0) at = make(changes, fd, at, end, &error);
    if (error) at = report(changes, directory, at, error);
  }
}

static size_t directory_before(struct changes *changes, size_t end) {
  size_t directory = 0;
  for (size_t at = 0; at <= end; at += size_of(change_at(changes, at)))
    if (change_at(changes, at)->kind == CHANGE_DIRECTORY) directory = at;
  return directory;
}

static void receive(struct changes *changes) {
  if (!changes->sent_size) return;
  int64_t made = ul_syscall(KW_ANSWER, 0, 0);
  size_t at = after(changes, 0, made);
  for (int error = failure_of(changes, made); error;) {
    size_t directory = directory_before(changes, at);
    at = report(changes, directory, at, error);
    size_t end = end_of_directory(changes, at);
    make_in(changes, directory, at, end);
    if (end == changes->sent_size) break;
    at = make(changes, changes->root, end, changes->sent_size, &error);
  }
  changes->sent_size = 0;
}

static void send(struct changes *changes) {
  receive(changes);
  uint8_t *bytes = changes->sent;
  changes->sent = changes->bytes;
  changes->sent_size = changes->used;
  changes->bytes = bytes;
  changes->used = 0;
  changes->in_directory = false;
  if (changes->sent_size) call(changes, KW_CHANGES_SENT, changes->root, 0, changes->sent_size);
}

void changes_make(struct changes *changes) {
  send(changes);
  receive(changes);
}

void changes_in(struct changes *changes, const char *directory, size_t length) {
  if (changes->directory && changes->directory_length == length && !memcmp(changes->directory, directory, length)) return;
  free(changes->directory);
  changes->directory = strndup(directory, length);
  if (!changes->directory) abort();
  changes->directory_length = length;
  changes->in_directory = false;
}

void *changes_add(struct changes *changes, struct change change, const char *name) {
  struct change directory = { .kind = CHANGE_DIRECTORY, .name_size = changes->directory_length + 1 };
  change.name_size = strlen(name) + 1;
  if (!changes->bytes && !((changes->bytes = malloc(CAPACITY)) && (changes->sent = malloc(CAPACITY)))) abort();
  if (changes->used + size_of(&directory) + size_of(&change) > CAPACITY) send(changes);
  if (!changes->in_directory) append(changes, directory, changes->directory);
  changes->in_directory = true;
  changes->last = changes->used;
  return append(changes, change, name);
}

void changes_drop_last(struct changes *changes) {
  changes->used = changes->last;
}
