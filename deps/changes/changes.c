#include <stdlib.h>
#include <string.h>
#include "changes.h"
#include "linux.h"

enum { KW_CHANGES = 0x7000, CAPACITY = 1 << 20, KEPT_FOR_ARGUMENTS = 64 };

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
  return (struct change *)(changes->bytes + at);
}

static void *append(struct changes *changes, struct change change, const char *name) {
  struct change *kept = change_at(changes, changes->used);
  *kept = change;
  uint8_t *bytes = (uint8_t *)(kept + 1);
  memset(bytes, 0, padded(change.name_size));
  memcpy(bytes, name, change.name_size - 1);
  changes->used += size_of(kept);
  return bytes + padded(change.name_size);
}

static size_t make(struct changes *changes, int directory, size_t from, size_t to, int *error) {
  int32_t failure = 0;
  size_t size = to - from;
  int64_t made = ul_call(KW_CHANGES, ul_imm(directory), ul_in(changes->bytes + from, size), ul_imm(size), ul_out(&failure, sizeof failure));
  *error = made < 0 ? error_number(made) : failure ? error_number(-failure) : 0;
  for (int64_t i = 0; i < made; i++) from += size_of(change_at(changes, from));
  return from;
}

static size_t end_of_directory(struct changes *changes, size_t at) {
  while (at < changes->used && change_at(changes, at)->kind != CHANGE_DIRECTORY) at += size_of(change_at(changes, at));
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

void changes_make(struct changes *changes) {
  for (size_t at = 0; at < changes->used;) {
    int error;
    size_t reached = make(changes, changes->root, at, changes->used, &error);
    if (!error) break;
    size_t directory = at;
    for (; at <= reached; at += size_of(change_at(changes, at)))
      if (change_at(changes, at)->kind == CHANGE_DIRECTORY) directory = at;
    at = report(changes, directory, reached, error);
    size_t end = end_of_directory(changes, at);
    make_in(changes, directory, at, end);
    at = end;
  }
  changes->used = 0;
  changes->in_directory = false;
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
  if (!changes->bytes && !(changes->bytes = malloc(CAPACITY))) abort();
  if (changes->used + size_of(&directory) + size_of(&change) > CAPACITY - KEPT_FOR_ARGUMENTS) changes_make(changes);
  if (!changes->in_directory) append(changes, directory, changes->directory);
  changes->in_directory = true;
  changes->last = changes->used;
  return append(changes, change, name);
}

void changes_drop_last(struct changes *changes) {
  changes->used = changes->last;
}
